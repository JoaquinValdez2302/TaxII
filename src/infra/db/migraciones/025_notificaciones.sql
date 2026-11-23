-- M8 — Notificaciones, QR de verificación y comprobantes (ADR 12 y ADR 13).
--
-- M8 es un consumidor de eventos, no un orquestador: no consulta tablas de otros módulos y no
-- hay claves foráneas entre esquemas (igual que `viajes`). `evento_id` y los identificadores
-- de usuarios/viajes son referencias opacas, no relaciones.
--
-- Deduplicación en dos niveles (ADR 12, decisión 2):
--   - `eventos_procesados` por `evento_id`, antes de cualquier efecto;
--   - claves de negocio (`notificaciones` por evento+destinatario+tipo y `comprobantes` por
--     referencia+usuario) para que un redelivery no duplique efectos aunque la fila de
--     deduplicación no hubiera alcanzado a confirmarse.
--
-- El QR guarda sólo la referencia al token de M6 (`token_id`): el token y su hash viven en
-- `viajes.qr_tokens` (ADR 13, decisión 2). El PDF del comprobante vive acá, una vez por
-- `(referencia_tipo, referencia_id, usuario_id)`, y el hash permite verificar la copia.

CREATE SCHEMA IF NOT EXISTS notificaciones;

CREATE TABLE IF NOT EXISTS notificaciones.eventos_procesados (
  evento_id uuid PRIMARY KEY,
  tipo text NOT NULL,
  procesado_en timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS notificaciones.notificaciones (
  id uuid PRIMARY KEY,
  evento_id uuid NOT NULL,
  destinatario_usuario_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN (
    'VIAJE_CREADO', 'CONDUCTOR_ASIGNADO', 'CONDUCTOR_ARRIBO', 'VIAJE_INICIADO',
    'VIAJE_FINALIZADO', 'VIAJE_CANCELADO', 'PAGO_CAPTURADO', 'PAGO_RECHAZADO',
    'REINTEGRO_EMITIDO', 'COMPROBANTE'
  )),
  canal text NOT NULL CHECK (canal IN ('email', 'push', 'sms')),
  estado text NOT NULL CHECK (estado IN ('pendiente', 'enviada', 'fallida')),
  reintentos integer NOT NULL DEFAULT 0 CHECK (reintentos >= 0),
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  enviado_en timestamptz,
  UNIQUE (evento_id, destinatario_usuario_id, tipo),
  CHECK (actualizado_en >= creado_en),
  CHECK (enviado_en IS NULL OR enviado_en >= creado_en)
);

-- Buzón del destinatario, con el desempate estable del proyecto.
CREATE INDEX IF NOT EXISTS notificaciones_destinatario_idx
  ON notificaciones.notificaciones (destinatario_usuario_id, creado_en DESC, id DESC);

-- La pasada de reintentos barre las fallidas por antigüedad.
CREATE INDEX IF NOT EXISTS notificaciones_reintentos_idx
  ON notificaciones.notificaciones (estado, actualizado_en)
  WHERE estado = 'fallida';

-- Un intento por número de envío. El número lo asigna el adaptador con
-- `COALESCE(MAX(numero), 0) + 1` y el índice único es la última defensa ante dos registros
-- simultáneos: el perdedor recalcula y reintenta la inserción.
CREATE TABLE IF NOT EXISTS notificaciones.intentos_notificacion (
  id uuid PRIMARY KEY,
  notificacion_id uuid NOT NULL
    REFERENCES notificaciones.notificaciones(id) ON DELETE CASCADE,
  numero integer NOT NULL CHECK (numero >= 1),
  estado text NOT NULL CHECK (estado IN ('enviado', 'fallido')),
  error_codigo text,
  creado_en timestamptz NOT NULL,
  UNIQUE (notificacion_id, numero)
);

CREATE TABLE IF NOT EXISTS notificaciones.qrs (
  id uuid PRIMARY KEY,
  viaje_id uuid NOT NULL,
  token_id uuid NOT NULL,
  expira_en timestamptz NOT NULL,
  creado_por uuid NOT NULL,
  creado_en timestamptz NOT NULL,
  CHECK (expira_en > creado_en)
);

CREATE INDEX IF NOT EXISTS notificaciones_qrs_viaje_idx
  ON notificaciones.qrs (viaje_id, creado_en DESC, id DESC);

CREATE TABLE IF NOT EXISTS notificaciones.comprobantes (
  id uuid PRIMARY KEY,
  referencia_tipo text NOT NULL CHECK (referencia_tipo IN ('VIAJE', 'PAGO', 'REINTEGRO')),
  referencia_id uuid NOT NULL,
  usuario_id uuid NOT NULL,
  pdf bytea NOT NULL,
  hash_pdf text NOT NULL CHECK (char_length(hash_pdf) = 64),
  creado_en timestamptz NOT NULL,
  UNIQUE (referencia_tipo, referencia_id, usuario_id)
);

CREATE INDEX IF NOT EXISTS notificaciones_comprobantes_usuario_idx
  ON notificaciones.comprobantes (usuario_id, creado_en DESC, id DESC);

CREATE TABLE IF NOT EXISTS notificaciones.tickets (
  id uuid PRIMARY KEY,
  referencia_tipo text NOT NULL CHECK (referencia_tipo IN ('viaje', 'general')),
  referencia_id uuid,
  motivo text NOT NULL CHECK (motivo IN ('PROBLEMA_VIAJE', 'PROBLEMA_PAGO', 'CONSULTA', 'OTRO')),
  descripcion text NOT NULL CHECK (char_length(descripcion) BETWEEN 1 AND 1000),
  estado text NOT NULL CHECK (estado IN ('abierto', 'en_proceso', 'resuelto', 'cerrado')),
  creado_por_usuario_id uuid NOT NULL,
  asignado_a_usuario_id uuid,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  cerrado_en timestamptz,
  CHECK (referencia_tipo <> 'viaje' OR referencia_id IS NOT NULL),
  CHECK (actualizado_en >= creado_en),
  CHECK (cerrado_en IS NULL OR cerrado_en >= creado_en)
);

CREATE INDEX IF NOT EXISTS notificaciones_tickets_creador_idx
  ON notificaciones.tickets (creado_por_usuario_id, creado_en DESC, id DESC);

CREATE INDEX IF NOT EXISTS notificaciones_tickets_creados_idx
  ON notificaciones.tickets (creado_en DESC, id DESC);

-- Historial inmutable de cambios del ticket. La fila de creación lleva `estado_anterior`
-- nulo: un ticket nace en `abierto` sin estado previo.
CREATE TABLE IF NOT EXISTS notificaciones.historial_tickets (
  id uuid PRIMARY KEY,
  ticket_id uuid NOT NULL REFERENCES notificaciones.tickets(id) ON DELETE CASCADE,
  estado_anterior text,
  estado_nuevo text NOT NULL,
  actor_usuario_id uuid,
  creado_en timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS notificaciones_historial_ticket_idx
  ON notificaciones.historial_tickets (ticket_id, creado_en, id);
