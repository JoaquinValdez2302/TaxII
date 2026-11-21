-- M7 — Tarifas, corte 3a (ADR 11, adenda de pagos): órdenes de cobro y operaciones.
--
-- Los importes se guardan en centavos enteros. Una orden por pagador y viaje (o reserva, para
-- M9) se protege con índices únicos parciales, y el historial financiero es una tabla
-- append-only de eventos con referencia determinista para que un reintento no duplique
-- operaciones (RF-7.6, RF-7.7 parcial).
--
-- No hay pasarela real: `metodo_pago_id` referencia un medio simulado y `referencia` guarda
-- sólo el identificador determinista que devuelve la pasarela simulada, nunca un token/PAN.

CREATE SCHEMA IF NOT EXISTS tarifas;

CREATE TABLE IF NOT EXISTS tarifas.ordenes (
  id uuid PRIMARY KEY,
  usuario_id uuid NOT NULL,
  conductor_usuario_id uuid,
  viaje_id uuid,
  reserva_id uuid,
  cotizacion_id uuid,
  tipo text NOT NULL CHECK (tipo IN ('viaje')),
  estado text NOT NULL CHECK (estado IN (
    'pendiente', 'autorizada', 'capturada',
    'reintegrada_parcial', 'reintegrada_total', 'cancelada'
  )),
  importe_centavos integer NOT NULL CHECK (importe_centavos >= 0),
  moneda char(3) NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  comision_centavos integer CHECK (comision_centavos IS NULL OR comision_centavos >= 0),
  neto_centavos integer CHECK (neto_centavos IS NULL OR neto_centavos >= 0),
  reintegrado_centavos integer NOT NULL DEFAULT 0 CHECK (reintegrado_centavos >= 0),
  metodo_pago_id uuid,
  regla_reparto text NOT NULL,
  detalle jsonb NOT NULL DEFAULT '{}'::jsonb,
  motivo_estado text,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  capturado_en timestamptz,
  CHECK (viaje_id IS NOT NULL OR reserva_id IS NOT NULL),
  CHECK (actualizado_en >= creado_en),
  CHECK (capturado_en IS NULL OR capturado_en >= creado_en),
  CHECK (reintegrado_centavos <= importe_centavos),
  -- Una captura siempre conoce comisión y neto, y ambos suman exactamente el importe.
  CHECK (estado <> 'capturada' OR (comision_centavos IS NOT NULL AND neto_centavos IS NOT NULL)),
  CHECK (comision_centavos IS NULL OR neto_centavos IS NULL
         OR comision_centavos + neto_centavos = importe_centavos)
);

-- Una orden por pagador y viaje. El índice parcial deja que `viaje_id` sea nulo en las
-- órdenes de reserva de M9 sin bloquearlas entre sí.
CREATE UNIQUE INDEX IF NOT EXISTS tarifas_ordenes_viaje_usuario_tipo_idx
  ON tarifas.ordenes (viaje_id, usuario_id, tipo)
  WHERE viaje_id IS NOT NULL;

-- Una orden por pagador y reserva (M9). Queda preparado desde este corte.
CREATE UNIQUE INDEX IF NOT EXISTS tarifas_ordenes_reserva_usuario_tipo_idx
  ON tarifas.ordenes (reserva_id, usuario_id, tipo)
  WHERE reserva_id IS NOT NULL;

-- Historial de pagos del pasajero y panel del conductor/operación.
CREATE INDEX IF NOT EXISTS tarifas_ordenes_usuario_idx
  ON tarifas.ordenes (usuario_id, creado_en DESC, id DESC);
CREATE INDEX IF NOT EXISTS tarifas_ordenes_conductor_idx
  ON tarifas.ordenes (conductor_usuario_id, creado_en DESC);
CREATE INDEX IF NOT EXISTS tarifas_ordenes_estado_idx
  ON tarifas.ordenes (estado, creado_en, id);

-- Historial financiero inmutable: autorizaciones, capturas, rechazos y, en cortes
-- posteriores, reintegros. No se actualiza ni se borra; la unicidad de
-- `(orden_id, tipo, referencia)` es la idempotencia de negocio de RF-7.6.
CREATE TABLE IF NOT EXISTS tarifas.operaciones (
  id uuid PRIMARY KEY,
  orden_id uuid NOT NULL REFERENCES tarifas.ordenes(id),
  tipo text NOT NULL CHECK (tipo IN ('autorizacion', 'captura', 'rechazo', 'reintegro')),
  estado text NOT NULL CHECK (estado IN ('aprobada', 'rechazada', 'capturada', 'reintegrada')),
  importe_centavos integer NOT NULL CHECK (importe_centavos >= 0),
  moneda char(3) NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  referencia text NOT NULL CHECK (char_length(referencia) BETWEEN 1 AND 200),
  datos jsonb NOT NULL DEFAULT '{}'::jsonb,
  ocurrido_en timestamptz NOT NULL,
  actor_usuario_id uuid,
  CONSTRAINT tarifas_operaciones_orden_tipo_referencia_key
    UNIQUE (orden_id, tipo, referencia)
);

CREATE INDEX IF NOT EXISTS tarifas_operaciones_orden_idx
  ON tarifas.operaciones (orden_id, ocurrido_en, id);
