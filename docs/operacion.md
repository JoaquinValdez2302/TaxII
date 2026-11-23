# Guía de operación: Redis, RabbitMQ y M8

Cómo ejecutar la composición completa o degradada, inspeccionar las colas y reaccionar a los
fallos del corte M8. Las decisiones están en el ADR 12 y el ADR 13; los contratos, en
[`docs/integraciones.md`](integraciones.md) y [`docs/eventos.md`](eventos.md).

## Modos de ejecución

**En memoria (sin ninguna tecnología externa).** Sólo Node.js; los adaptadores de caché,
mensajería y canales de notificación son de memoria:

```bash
npm ci
npm run dev:memoria
```

Los selectores vienen en `memoria` por omisión, así que no hace falta ninguna variable: el
outbox entrega los eventos en proceso, el bus del SSE es local y los canales de notificación
son simulados.

**Pila completa (PostgreSQL + Redis + RabbitMQ).** Compose ofrece los brokers bajo el perfil
`integraciones`, que no se levanta por omisión:

```bash
docker compose --profile integraciones up -d   # db + api + redis + rabbitmq
npm run setup                                  # migraciones y semilla
```

Y el entorno apunta a los adaptadores reales:

```
PERSISTENCIA=postgres
CACHE_ADAPTADOR=redis
REDIS_URL=redis://localhost:6379
MENSAJERIA_ADAPTADOR=rabbitmq
RABBITMQ_URL=amqp://taxii:taxii@localhost:5672
```

Los adaptadores reales se rechazan con `PERSISTENCIA=memoria`; las URLs son obligatorias con
su selector. `docker compose down` detiene también los servicios del perfil.

## Variables relevantes del corte M8

| Variable | Por omisión | Qué gobierna |
|---|---|---|
| `CACHE_ADAPTADOR` / `REDIS_URL` | `memoria` / — | Fuente de la posición vigente y del TTL, y fanout del SSE por pub/sub |
| `REDIS_PING_TIMEOUT_MS` | 1000 | Timeout del `PING` de `/ready` |
| `MENSAJERIA_ADAPTADOR` / `RABBITMQ_URL` | `memoria` / — | Transporte de los eventos durables de M8 |
| `RABBITMQ_EXCHANGE` / `RABBITMQ_QUEUE` | `taxii.eventos` / `taxii.m8.notificaciones` | Topología del consumidor |
| `RABBITMQ_PREFETCH` | 10 | Mensajes en vuelo por consumidor |
| `RABBITMQ_RECONEXION_MS` | 2000 | Base de reconexión ante caídas del broker |
| `OUTBOX_INTERVALO_MS` / `OUTBOX_LOTE` | 1000 / 100 | Ritmo y tamaño de la pasada del relay |
| `OUTBOX_REINTENTOS_MAXIMOS` | 10 | Tope de reintentos del outbox |
| `NOTIFICACIONES_REINTENTOS_MAXIMOS` / `NOTIFICACIONES_REINTENTO_BASE_MS` | 3 / 2000 | Reintentos automáticos de notificaciones fallidas y base de su backoff |
| `VIAJES_QR_TTL_MS` | 300000 | Vigencia del token QR de inicio (5 minutos) |

El listado completo y comentado está en `.env.example`.

## Inspección de la cola de mensajes muertos

La consola de administración de RabbitMQ está en `http://localhost:15672` (usuario y
contraseña `taxii`/`taxii` en el perfil local). Muestra las colas
`taxii.m8.notificaciones` y `taxii.m8.notificaciones.dlq`, su profundidad y la tasa de
consumo. Desde adentro del contenedor, lo mismo por CLI:

```bash
docker exec taxii-rabbitmq rabbitmqctl list_queues name messages consumers
```

Una DLQ que crece es un evento procesado cinco veces sin éxito (o un mensaje no JSON): conviene
leer el cuerpo de un mensaje con la consola, corregir la causa y republicarlo, o purgar la cola
cuando el contenido ya no interesa.

## Métricas

Los trabajos del corte se registran con `registrarJob`, igual que los existentes, y heredan
las métricas `taxii.jobs.runs` y `taxii.jobs.duration` con la etiqueta `taxii.job`:

- `taxii.job.outbox.publicacion`: pasada del relay (duración y resultado, con
  `taxii.outbox.publicados` y `taxii.outbox.fallidos` en el tramo).
- `taxii.job.notificaciones.reintentos`: pasada de reintentos de notificaciones.

Además, el ADR 12 declara contadores de cardinalidad baja para el caché y la mensajería
(`taxii.cache.operaciones`, `taxii.mensajeria.publicados`, `taxii.mensajeria.procesados` y
`taxii.outbox.pendientes{modulo}`). Los logs del relay y del consumidor registran `eventoId` y
`agregadoId`, nunca el cuerpo del mensaje.

## Troubleshooting

| Síntoma | Causa probable | Qué mirar |
|---|---|---|
| `taxii.outbox.pendientes` crece y las filas quedan con `intentos` subiendo | El broker no responde o la publicación falla | Logs del relay (`relay del outbox procesado` / `publicación de evento del outbox falló`); estado de RabbitMQ; `proximo_intento_en` y `error` en `{modulo}.outbox_eventos`. El outbox acumula sin perder nada: al volver el broker, drena solo |
| `/ready` responde `503` con la pila completa levantada | Redis no responde al `PING` o RabbitMQ no conecta dentro del timeout | `docker compose --profile integraciones ps` y los healthchecks; `redis-cli ping` y `rabbitmq-diagnostics -q ping` |
| Notificaciones `fallida` con reintentos agotados | El canal simulado falló reiteradamente o el destinatario no tiene contacto | `notificaciones.intentos_notificacion`: cada fila lleva `estado`, `error_codigo` y `numero`. Reenviar manualmente por `POST /notificaciones/{id}/reenviar` crea un intento nuevo sin duplicar |
| Un evento se procesa dos veces | Redelivery de RabbitMQ (entrega al menos una vez) | No es un bug: la deduplicación por `eventoId` en `notificaciones.eventos_procesados` y las claves de negocio impiden efectos duplicados |
| La DLQ acumula mensajes | Efecto que falla sistemáticamente o cuerpo no JSON | Consola en `15672` → cola `taxii.m8.notificaciones.dlq`; corregir y republicar o purgar |

La degradación completa ante la caída de un broker y el orden de apagado están en
[`docs/integraciones.md`](integraciones.md).
