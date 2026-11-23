# ADR 13: Notificaciones, QR de verificación y comprobantes

- **Estado:** Aceptado.
- **Fecha:** 22 de noviembre de 2026.
- **Módulos afectados:** M8 (notificaciones), M6 (viajes), M1/M2/M3 (contactos).
- **Requisitos:** RF-8.1 a RF-8.8.

## Contexto

M6 emite el código de inicio del viaje (secreto de 6 dígitos que sólo se entrega una vez al
pasajero, ADR 8), pero no notifica a los participantes, no produce comprobantes ni canaliza
soporte. M8 agrega esas responsabilidades sin convertirse en una segunda fuente de verdad del
viaje: M8 consume eventos durables por RabbitMQ (ADR 12) y pide datos a los módulos dueños a
través de puertos.

## Decisión 1: M8 es un consumidor de eventos, no un orquestador

- M8 no consulta tablas de otros módulos. Recibe eventos (`viaje_creado`, `viaje_arribo`,
  `viaje_iniciado`, `viaje_finalizado`, `viaje_cancelado`, `solicitud_asignada`, eventos de
  pago) y decide qué notificación, QR, comprobante o ticket corresponde.
- Los destinatarios se resuelven con un `ServicioContactos` armado en composición sobre puertos
  existentes: `ServicioIdentidad` para email/nombre/rol y los repositorios de clientes y
  conductores para teléfono y canal preferido. No hay joins entre esquemas.
- La deduplicación por `eventoId` es requisito previo de cualquier efecto (ADR 12): un evento
  redelivered no duplica notificaciones ni comprobantes.

## Decisión 2: el QR envuelve un token opaco de M6, no el secreto

El código de inicio sigue siendo propiedad exclusiva de M6 (ADR 8, decisión 2). Para el QR:

- M6 expone un caso `emitirTokenQr` que genera un token opaco de alta entropía
  (`randomBytes(32)` en base64url), guarda **sólo su hash** en `viajes.qr_tokens` con
  expiración, y lo entrega una única vez al solicitante.
- El token es de **un solo uso** y de vida corta (`VIAJES_QR_TTL_MS`, default 5 minutos): M6 lo
  consume atómicamente (`UPDATE ... WHERE usado_en IS NULL RETURNING`) al escanear, igual que
  `verificarCodigo`.
- M8 recibe `{viajeId, tokenId, expiraEn}` por el puerto `ServicioQrViajes` y codifica el QR
  con esa referencia. El token viaja una sola vez, del servidor al pasajero; nunca entra en
  RabbitMQ, logs, métricas ni respuestas idempotentes (la idempotencia persiste el cuerpo de la
  respuesta, así que la emisión del QR no usa `Idempotency-Key`).
- El código de 6 dígitos no se reutiliza para el QR: su entropía (10⁶) lo hace adivinable en
  bruto, y el ADR 8 ya lo protege con hash, intentos y emisión única.
- La redacción de logs incorpora `tokenQr`/`qr` junto a los campos sensibles existentes.

## Decisión 3: notificaciones con reintentos y seguimiento

- `notificaciones.notificaciones` guarda una fila por `(evento, destinatario, tipo)` y
  `notificaciones.intentos` registra cada envío con estado y error.
- Los canales de envío están detrás del puerto `NotificadorCanal` (`email`|`push`|`sms`). En
  este corte los adaptadores son simulados y deterministas (`memoria` y `log`): T-023, las
  integraciones con proveedores externos, queda fuera de este incremento por decisión explícita.
- El reintento lo maneja un trabajo periódico: reintenta envíos fallidos hasta
  `NOTIFICACIONES_REINTENTOS_MAXIMOS` con backoff acotado y luego los deja en `fallida`, con su
  historial de intentos. Reenviar manualmente (`POST /notificaciones/{id}/reenviar`) crea un
  intento nuevo bajo `Idempotency-Key`, sin duplicar la notificación.
- El canal preferido sale de las preferencias del cliente (default `email`); si el destinatario
  no tiene perfil (operador, administrador) se usa `email`.

## Decisión 4: comprobantes PDF y tickets

- El comprobante se genera con `pdf-lib` a partir de la vista del viaje o de la orden de pago
  que entregan los puertos `ServicioViajes`/`ServicioTarifas`; el PDF se guarda una vez por
  `(viaje|orden, usuario, tipo)` en `notificaciones.comprobantes` y se entrega por HTTP con
  `Content-Type: application/pdf`, con la misma autorización por recurso que el resto de la
  API. La generación es determinista y verificable en memoria.
- Los tickets (`notificaciones.tickets`) nacen de errores de viaje/pago o de una solicitud
  explícita del pasajero/conductor; un operador o administrador los atiende y cierra. Cada
  cambio de estado queda en `notificaciones.historial_tickets`.
- Ni el PDF ni los tickets contienen el código de inicio ni datos de otros participantes.

## Decisión 5: estados como datos

Los estados de notificación (`pendiente|enviada|fallida|reintentando`), intento, QR
(`vigente|usado|expirado`) y ticket (`abierto|en_proceso|resuelto|cerrado`) viven como tablas de
transiciones en `src/dominio/notificaciones/modelos.js`, siguiendo la regla de M6: nada de
cadenas de `if` en los casos de uso.

## Consecuencias

- Nuevo esquema `notificaciones` y tres migraciones nuevas (outbox, `viajes.qr_tokens`, M8).
- M6 suma dos operaciones de repositorio (guardar/consumir token QR) y un puerto; su máquina de
  estados no cambia.
- El contrato HTTP crece con notificaciones, comprobantes y tickets; `openapi.yaml`,
  `docs/api.md`, `docs/modelo.md`, `docs/trazabilidad.md` y `docs/eventos.md` se actualizan.
- El bus en memoria y los adaptadores simulados mantienen demostrable todo M8 sin Docker; los
  adaptadores reales se verifican en el trabajo de CI `integraciones`.
