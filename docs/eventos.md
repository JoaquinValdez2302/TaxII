# Catálogo de eventos

Este documento describe los eventos durables que transporta RabbitMQ y que consume el módulo
M8 (RF-8.8). Las decisiones que lo gobiernan están en el ADR 12 (Redis, RabbitMQ y outbox
transaccional) y en el ADR 13 (notificaciones, QR y comprobantes). El contrato HTTP completo
está en [`openapi.yaml`](../openapi.yaml) y [`api.md`](api.md).

## Eventos de M8 (RabbitMQ)

Los módulos emisores (despacho, viajes y tarifas) publican eventos **después** de confirmar su
transacción local, mediante una fila de outbox insertada en la misma transacción y un relay
periódico que la entrega al broker. El modo memoria entrega los mismos eventos en proceso, con
el mismo contrato de mensaje.

### Envoltorio del mensaje

```json
{
  "eventoId": "uuid",
  "tipo": "viaje_finalizado",
  "modulo": "viajes",
  "agregadoId": "uuid",
  "datos": {},
  "requestId": "uuid",
  "publicadoEn": "2026-11-22T12:00:00.000Z",
  "esquemaVersion": 1
}
```

| Campo | Tipo | Regla |
|---|---|---|
| `eventoId` | UUID | Identidad del mensaje; es la clave de deduplicación de M8 |
| `tipo` | texto | Tipo del evento con el formato `{modulo}.{tipo}` (por ejemplo `viajes.viaje_finalizado`) |
| `modulo` | texto | Módulo emisor: `despacho`, `viajes` o `tarifas` |
| `agregadoId` | UUID | Agregado que originó el evento (solicitud, viaje u orden) |
| `datos` | objeto | Sólo identificadores y valores no sensibles; nunca el código de inicio, tokens, hashes, coordenadas ni datos personales |
| `requestId` | UUID \| nulo | Pedido HTTP que originó el evento, para correlacionar |
| `publicadoEn` | ISO 8601 | Instante de publicación |
| `esquemaVersion` | entero | Versión del contrato, hoy `1` |

El `traceparent` de la fila de outbox viaja como encabezado del mensaje, de modo que el
consumidor M8 continúa el trace del viaje o del pago que originó el evento (ADR 12, decisión 4).

### Topología

- **Exchange:** `taxii.eventos`, tipo `topic`, durable.
- **Routing key:** `{modulo}.{tipo}` (el `tipo` completo del mensaje).
- **Cola:** `taxii.m8.notificaciones`, durable, enlazada con `#`; consumo con `noAck: false` y
  prefetch configurable (`RABBITMQ_PREFETCH`).
- **DLQ:** `taxii.m8.notificaciones.dlq`, durable, vía dead-letter exchange por defecto. Un
  mensaje termina acá tras cinco reintentos fallidos o cuando su cuerpo no es JSON válido.

### Correspondencia evento → notificación y comprobante

`procesarEvento` (`src/dominio/notificaciones/servicio.js`) traduce cada evento del outbox a
notificaciones y comprobantes según el plan declarado como dato:

| Evento | Notificaciones | Comprobante |
|---|---|---|
| `viajes.viaje_creado` | `VIAJE_CREADO` al cliente | — |
| `viajes.conductor_arribo` | `CONDUCTOR_ARRIBO` al cliente | — |
| `viajes.viaje_iniciado` | `VIAJE_INICIADO` al cliente | — |
| `viajes.viaje_finalizado` | `VIAJE_FINALIZADO` al cliente y al conductor | `VIAJE` (para el cliente) |
| `viajes.viaje_cancelado` | `VIAJE_CANCELADO` al cliente | — |
| `despacho.solicitud_asignada` | `CONDUCTOR_ASIGNADO` | — |
| `tarifas.captura` | `PAGO_CAPTURADO` al pagador de la orden | `PAGO` |
| `tarifas.rechazo` | `PAGO_RECHAZADO` al pagador de la orden | — |
| `tarifas.reintegro` | `REINTEGRO_EMITIDO` al pagador de la orden | `REINTEGRO` |

Los tipos de evento desconocidos se ignoran sin marcar el evento como procesado. Los
destinatarios se resuelven por puertos (`ServicioViajesConsulta` para los participantes del
viaje, `ServicioTarifasConsulta` para el dueño de una orden y `ServicioContactos` para el
canal), nunca consultando tablas de otros módulos.

### Deduplicación

RabbitMQ entrega al menos una vez, así que el consumidor **deduplica por `eventoId`** antes de
cualquier efecto: la fila de `notificaciones.eventos_procesados` (clave primaria `evento_id`)
se confirma después de persistir las notificaciones y comprobantes, y las claves de negocio
(`UNIQUE (evento_id, destinatario, tipo)` en notificaciones y
`UNIQUE (referencia, usuario)` en comprobantes) la refuerzan si la marca no alcanzó a
confirmarse. El ack de RabbitMQ llega únicamente después de persistir el efecto y la fila de
deduplicación (ADR 12, decisión 2).
