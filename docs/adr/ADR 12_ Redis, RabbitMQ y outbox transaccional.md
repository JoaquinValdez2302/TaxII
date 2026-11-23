# ADR 12: Redis, RabbitMQ y outbox transaccional

- **Estado:** Aceptado.
- **Fecha:** 22 de noviembre de 2026.
- **Módulos afectados:** M4 (ubicación), M5 (despacho), M6 (viajes), M7 (tarifas), M8
  (notificaciones), composición y arranque del servidor.
- **Requisitos:** RNF-10, RNF-11, T-022, RF-8.8. Reemplaza la limitación "bus en proceso"
  registrada en el ADR 8 (decisión 5) y adopta parte de la infraestructura prevista en la
  sección 5 del `docs/plan.md` para Fase 2.

## Contexto

Hasta este incremento el bus de eventos de M6 vivía en proceso (`src/infra/viajes/busEventosMemoria.js`),
la vigencia de posiciones se resolvía con PostgreSQL y no existía consumo asíncrono de eventos.
Con varias instancias detrás de un balanceador, un suscriptor SSE sólo recibía en vivo los
eventos originados en su instancia, y M8 no tenía de dónde recibir los eventos de viaje.

Este ADR adopta Redis y RabbitMQ sin renunciar al modo sin infraestructura externa: los dos
tienen adaptadores reales y de memoria, seleccionados por configuración, con default `memoria`.

## Decisión 1: Redis para la vigencia de posiciones y el fanout de SSE

Redis es la fuente de verdad de la **posición vigente** de cada conductor y de su **TTL**:

- Claves `ubicacion:vigente:{conductorUsuarioId}` con `EXPIRE` igual al TTL de ubicación
  (`UBICACION_TTL_MS`), y conjuntos ordenados `ubicacion:celda:{geohash}` cuyo score es el
  instante de expiración.
- La actualización es una sola operación atómica (script Lua): si la posición recibida es más
  nueva que la vigente, reemplaza la clave, actualiza su TTL y mueve al conductor a la celda
  nueva; si es más vieja, la descarta. Esto preserva la semántica last-write-wins que ya
  garantizaba el `upsert` condicional de PostgreSQL.
- La lectura `buscarVigentesEnCeldas` barre el conjunto ordenado desde el corte `desde =
  ahora - TTL`, descarta miembros vencidos y devuelve la posición vigente de cada conductor,
  con la misma forma que el repositorio PostgreSQL.
- PostgreSQL **conserva el historial completo** (`guardarPosiciones`, retención y podado). El
  decorador por lotes sigue funcionando por encima del repositorio Redis tal como lo hace sobre
  el de PostgreSQL: la vigencia es el dato caliente, el historial es el dato durable.

La decisión reemplaza la vigencia en PostgreSQL pero no la duplica: no hay dos fuentes de verdad
para "quién está dónde ahora". El ADR 5 queda vigente en sus decisiones de retención y de
mediciones, con el agregado de que la arquitectura del sistema bajo carga **cambió** y las
mediciones anteriores describen la variante PostgreSQL; la variante Redis se mide de nuevo.

### Bus de eventos por pub/sub

`crearBusEventosRedis` implementa el mismo puerto `BusEventos` con pub/sub:

- Un canal por viaje (`taxii:viaje:{id}:eventos`) o un canal único con filtrado local; se usa un
  canal por viaje para no retransmitir a suscriptores de viajes que no miran.
- El adaptador mantiene suscriptores locales por viaje (como el bus en memoria) y usa una
  conexión subscriber separada de la de comandos, porque una conexión en modo subscriber no
  puede ejecutar comandos normales.
- `publicar` sigue siendo síncrono para el dominio: dispara el `PUBLISH` sin bloquear el flujo
  del viaje. Si Redis no está disponible, el error se registra y el evento **no** se pierde:
  el cliente reconecta con `Last-Event-ID` y el historial de transiciones en PostgreSQL se lo
  sirve (ADR 8, decisión 5). La recuperación no depende del pub/sub.
- El modo memoria conserva el bus en proceso de siempre. Con Redis, una instancia que publica
  retransmite a todas las instancias suscritas.

## Decisión 2: RabbitMQ para eventos durables de M8, con outbox transaccional

RabbitMQ transporta los eventos que M8 consume (RF-8.8), no el SSE de M6. Un evento se publica
**después** de que su transacción local commitó, y para eso existe un outbox por módulo emisor:

- `despacho.outbox_eventos`, `viajes.outbox_eventos`, `tarifas.outbox_eventos`. Cada fila
  guarda `id`, `tipo`, `agregado_id`, `datos`, `request_id`, `traceparent`, `creado_en`,
  `publicado_en`, `intentos`, `proximo_intento_en` y `error`.
- La fila se inserta **en la misma transacción** que el hecho de negocio (la transición del
  viaje, el evento de despacho, la operación de pago). Nunca se llama a RabbitMQ dentro de una
  transacción (ADR 4/6): publicar dentro de una transacción acopla su duración a la red y puede
  duplicar mensajes si la transacción se revierte.
- Un relay por módulo (patrón de trabajo periódico existente) selecciona filas sin publicar con
  `FOR UPDATE SKIP LOCKED LIMIT N`, las publica al exchange `taxii.eventos` con routing key
  `{modulo}.{tipo}`, y marca `publicado_en`. Si la publicación falla, incrementa `intentos` y
  agenda `proximo_intento_en` con backoff acotado. Dos relays concurrentes no publican dos
  veces gracias a `SKIP LOCKED`.
- El modo memoria usa una cola en proceso que entrega el evento al consumidor M8 de forma
  inmediata (post-commit), con la misma interfaz.

### Contrato del mensaje

```json
{
  "eventoId": "uuid",
  "tipo": "viaje_finalizado",
  "modulo": "viajes",
  "agregadoId": "uuid",
  "datos": {},
  "requestId": "uuid",
  "traceparent": null,
  "esquemaVersion": 1,
  "publicadoEn": "2026-11-22T12:00:00.000Z"
}
```

- `datos` sólo contiene identificadores y valores no sensibles; nunca el código de inicio del
  viaje, tokens, coordenadas ni datos personales.
- El consumidor M8 deduplica por `eventoId` con una restricción única en su esquema antes de
  aplicar efectos, de modo que una redelivery de RabbitMQ (at-least-once) no duplica
  notificaciones ni comprobantes.
- El consumo reconoce (ack) sólo después de persistir el efecto y la fila de deduplicación. Si
  el efecto falla, se reintenta con backoff y termina en una cola de mensajes muertos
  (`taxii.m8.notificaciones.dlq`) después del máximo configurable.

## Decisión 3: configuración y degradación

- `CACHE_ADAPTADOR` (`memoria`|`redis`) y `MENSAJERIA_ADAPTADOR`
  (`memoria`|`rabbitmq`) eligen los adaptadores; `REDIS_URL` y `RABBITMQ_URL` sólo se exigen
  cuando el adaptador real está activo, y los adaptadores reales se rechazan si
  `PERSISTENCIA=memoria`. El default de ambos selectores es `memoria`.
- `npm ci && npm run dev:memoria` sigue arrancando sin Docker ni credenciales: los adaptadores
  de memoria implementan la misma interfaz sin red.
- El API **no depende** de Redis ni de RabbitMQ para servir viajes: si el broker no responde,
  las posiciones vigentes caen a un error de disponibilidad acotado (la operación falla con un
  código de infraestructura) y el outbox acumula mensajes. `GET /ready` reporta `503` sólo
  cuando un adaptador real activo no responde dentro de un timeout corto; `GET /health` sigue
  sin dependencias.
- El cierre ordenado detiene relay y consumidor, cierra canales/conexiones de RabbitMQ y Redis
  antes de cerrar el pool, y los trabajos periódicos no arrancan con `crearAppDePrueba` (los
  inicia `src/servidor.js`, igual que los trabajos existentes).

## Decisión 4: métricas y trazabilidad

- Métricas de cardinalidad baja: `taxii.cache.operaciones{operacion,resultado}`,
  `taxii.mensajeria.publicados{tipo,resultado}`, `taxii.mensajeria.procesados{tipo,resultado}`,
  `taxii.outbox.pendientes{modulo}`.
- Cada publicación y consumo hereda el `traceparent` de la fila de outbox, así el consumidor M8
  continúa el trace del viaje que originó el evento.
- Los logs del relay y del consumidor registran `eventoId` y `agregadoId`, nunca los datos del
  mensaje.

## Consecuencias

- Nueva dependencia operativa opcional: Redis y RabbitMQ sólo se exigen con los selectores
  reales; compose los ofrece bajo el profile `integraciones` y CI tiene un trabajo dedicado.
- El bus en memoria de M6 se conserva como adaptador default; el dominio no cambia.
- La adopción de Redis para la vigencia obliga a remedir la tarea pesada y a actualizar el
  ADR 5 y `docs/mediciones.md` con la comparación honesta entre variantes.
