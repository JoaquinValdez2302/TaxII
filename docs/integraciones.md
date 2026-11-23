# Integraciones: Redis, RabbitMQ y outbox

Este documento describe las dependencias externas del corte M8, sus contratos, la política de
degradación y la recuperación. Las decisiones están en el
[ADR 12](<adr/ADR 12_ Redis, RabbitMQ y outbox transaccional.md>); el catálogo de eventos, en
[`docs/eventos.md`](eventos.md), y la operación diaria, en
[`docs/operacion.md`](operacion.md).

Las dos dependencias son **opcionales**: los selectores `CACHE_ADAPTADOR` (`memoria`|`redis`)
y `MENSAJERIA_ADAPTADOR` (`memoria`|`rabbitmq`) vienen en `memoria` por omisión, de modo que
`npm ci && npm run dev:memoria` arranca sin red ni credenciales. Los adaptadores reales
exigen `PERSISTENCIA=postgres` y sus URLs (`REDIS_URL`, `RABBITMQ_URL`); el entorno rechaza
cualquier otra combinación al arrancar.

## Redis

Activación: `CACHE_ADAPTADOR=redis` con `REDIS_URL`. Imagen de referencia `redis:7-alpine`
(servicio `redis` del perfil Compose `integraciones`).

Estructura de claves:

- `ubicacion:vigente:{conductorUsuarioId}`: hash con la posición vigente, con `EXPIRE` igual
  al TTL de ubicación (`UBICACION_TTL_MS`). El TTL lo administra Redis: la clave desaparece
  sola y la lectura nunca ve una posición más vieja que el TTL.
- `ubicacion:celda:{geohash}`: conjunto ordenado de conductores; el score es el instante de
  expiración de la posición (`recibidaEn + TTL`). La búsqueda barre desde el corte
  `ahora - TTL` y descarta los vencidos.
- `taxii:viaje:{id}:eventos`: canal pub/sub del bus de eventos de M6, uno por viaje.

Semántica:

- La actualización es **una sola operación atómica** (script Lua) que preserva el
  last-write-wins del upsert condicional de PostgreSQL: si la posición recibida es más nueva
  que la vigente reemplaza el hash, renueva el TTL y mueve al conductor a la celda nueva; si es
  más vieja, la descarta.
- El historial completo y la retención (`UBICACION_RETENCION_DIAS`) siguen en PostgreSQL: Redis
  es la fuente de la posición vigente, no un duplicado del historial.
- Se usan **dos conexiones**: una de comandos (lecturas, escrituras, script Lua) y una
  suscriptora para el pub/sub, porque una conexión en modo subscriber no puede ejecutar
  comandos normales. El fanout del SSE publica sin bloquear el flujo del viaje; si Redis no
  está disponible el error se registra y la recuperación por `Last-Event-ID` sigue leyendo el
  historial desde la base.

## RabbitMQ

Activación: `MENSAJERIA_ADAPTADOR=rabbitmq` con `RABBITMQ_URL`. Imagen de referencia
`rabbitmq:3-management-alpine` (servicio `rabbitmq` del perfil `integraciones`; consola de
administración en el puerto `15672`).

Topología:

- Exchange `taxii.eventos`, tipo `topic`, durable. Routing key `{modulo}.{tipo}`.
- Cola `taxii.m8.notificaciones`, durable, enlazada con `#`.
- Cola de mensajes muertos `taxii.m8.notificaciones.dlq`, durable, vía dead-letter exchange por
  defecto con routing key `taxii.m8.notificaciones.dlq`.
- Consumo con `noAck: false` y prefetch configurable (`RABBITMQ_PREFETCH`, 10 por omisión).

Política de ack/nack:

- El **ack** llega sólo después de persistir el efecto y la fila de deduplicación por
  `eventoId`: una redelivery no duplica notificaciones ni comprobantes.
- Si el procesamiento lanza, el mensaje se reencola (`nack` con requeue) hasta **cinco
  reintentos** y entonces se rechaza hacia la **DLQ**. El conteo es local por `messageId` y se
  refuerza con las entradas `x-death` cuando el mensaje ya pasó por un ciclo de
  dead-lettering (RabbitMQ reescribe ese encabezado en los mensajes publicados por clientes).
- Un cuerpo que **no es JSON válido** va directo a la DLQ: reintentarlo no lo arregla.

## Outbox transaccional

Tres tablas, una por módulo emisor: `despacho.outbox_eventos`, `viajes.outbox_eventos` y
`tarifas.outbox_eventos` (migración 023).

- La fila se inserta **en la misma transacción** que el hecho de negocio (la transición del
  viaje, el evento de despacho, la operación de pago). Nunca se llama a RabbitMQ dentro de una
  transacción: se acoplaría su duración a la red y se podrían duplicar mensajes ante un
  rollback.
- Un relay por módulo (trabajo periódico, `OUTBOX_INTERVALO_MS`) reclama las filas sin
  publicar con `FOR UPDATE SKIP LOCKED` en lotes de `OUTBOX_LOTE`, las publica y marca
  `publicado_en`. Dos relays concurrentes no publican dos veces la misma fila.
- Ante una publicación fallida, `intentos + 1` y `proximo_intento_en` con backoff acotado:
  `min(reintentoBaseMs · 2^intentos, 60 s)`.
- El modo memoria usa una cola en proceso que entrega el evento al consumidor M8 de forma
  inmediata (post-commit), con la misma interfaz y el mismo contrato de mensaje.

## Readiness

- `GET /health` sigue **sin dependencias**: responde mientras el proceso esté vivo.
- `GET /ready` responde `503` cuando un adaptador real activo no responde: hace `PING` a Redis
  con timeout corto (`REDIS_PING_TIMEOUT_MS`) y, con `MENSAJERIA_ADAPTADOR=rabbitmq`, intenta
  la conexión con RabbitMQ dentro de un límite de tiempo; además verifica que las tablas
  esperadas (incluidas las de M8 y los outboxes) existan en la base.

## Degradación

- El API **no depende** de Redis ni de RabbitMQ para servir viajes y pagos. Si Redis no
  responde, la búsqueda de posiciones vigentes falla con un error de infraestructura acotado;
  el resto de los flujos sigue funcionando.
- Si RabbitMQ no responde, el outbox **acumula** mensajes y el relay reintenta con backoff; no
  se pierden eventos y el consumidor los procesa cuando el broker vuelve. Las métricas
  `taxii.outbox.pendientes{modulo}` y los logs del relay lo hacen visible.
- La reconexión es perezosa: el publicador y el consumidor reabren la conexión en el próximo
  intento y registran el error sin derribar el proceso.

## Apagado ordenado

Al recibir `SIGTERM`/`SIGINT` (y en el `cerrar()` de composición):

1. Se detienen los trabajos periódicos (limpieza de ubicaciones, vencimientos de despacho,
   reintentos de notificaciones) y los relays del outbox.
2. Se detiene el consumidor y se cierran canal y conexión de RabbitMQ.
3. Se cierran las dos conexiones de Redis (comandos y suscriptora).
4. Recién entonces se cierra el pool de PostgreSQL y la telemetría.

El orden garantiza que no quede una publicación a mitad de camino ni un mensaje consumido sin
confirmar cuando el proceso sale; los mensajes no confirmados vuelven a la cola y el outbox
conserva las filas sin marcar para la próxima pasada.
