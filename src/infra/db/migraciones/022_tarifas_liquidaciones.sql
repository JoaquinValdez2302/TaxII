-- M7 — Tarifas, corte 5a (ADR 11, adenda del corte 5): liquidaciones al conductor (RF-7.8).
--
-- Una liquidación cubre un conductor y un período inclusivo `desde`..`hasta` en UTC sobre
-- `ordenes.capturado_en`. El bruto es lo capturado menos lo reintegrado; la comisión se retiene
-- y el neto es lo que recibe el conductor. Los importes se guardan en centavos enteros.
--
-- El pago es simulado: no hay transferencia ni pasarela real. La liquidación pasa de
-- `pendiente` a `liquidada` con una referencia `sim-liq-<id>`; no se guardan cuentas ni datos
-- bancarios.
--
-- Invariantes:
-- - una liquidación por `(conductor_usuario_id, desde, hasta)`, protegida por índice único;
-- - una orden participa de **una sola** liquidación, protegida por `UNIQUE (orden_id)`;
-- - una liquidación liquidada siempre conoce referencia, fecha y actor del pago;
-- - no hay FK ni consultas fuera del esquema `tarifas`.

CREATE SCHEMA IF NOT EXISTS tarifas;

CREATE TABLE IF NOT EXISTS tarifas.liquidaciones (
  id uuid PRIMARY KEY,
  conductor_usuario_id uuid NOT NULL,
  desde date NOT NULL,
  hasta date NOT NULL,
  estado text NOT NULL CHECK (estado IN ('pendiente', 'liquidada')),
  moneda char(3) NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  total_bruto_centavos integer NOT NULL CHECK (total_bruto_centavos >= 0),
  comision_centavos integer NOT NULL CHECK (comision_centavos >= 0),
  total_neto_centavos integer NOT NULL CHECK (total_neto_centavos >= 0),
  cantidad_ordenes integer NOT NULL CHECK (cantidad_ordenes >= 0),
  referencia text,
  creado_por uuid,
  liquidada_por uuid,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  liquidada_en timestamptz,
  CHECK (hasta >= desde),
  -- La comisión y el neto reparten exactamente el bruto liquidado, sin perder un centavo.
  CHECK (comision_centavos + total_neto_centavos = total_bruto_centavos),
  -- Un pago simulado deja siempre su asiento completo; una pendiente no lo tiene.
  CHECK (
    estado = 'pendiente'
    OR (referencia IS NOT NULL AND liquidada_en IS NOT NULL AND liquidada_por IS NOT NULL)
  ),
  CONSTRAINT tarifas_liquidaciones_conductor_periodo_key
    UNIQUE (conductor_usuario_id, desde, hasta)
);

-- Listado del conductor: el período más reciente primero y desempate estable por id.
CREATE INDEX IF NOT EXISTS tarifas_liquidaciones_conductor_idx
  ON tarifas.liquidaciones (conductor_usuario_id, desde DESC, id DESC);
-- Panel administrativo por estado, del más reciente al más viejo.
CREATE INDEX IF NOT EXISTS tarifas_liquidaciones_estado_idx
  ON tarifas.liquidaciones (estado, creado_en DESC, id);

-- Línea de liquidación: el aporte de una orden de cobro. `UNIQUE (orden_id)` es la garantía de
-- que una orden no se liquide dos veces, incluso si dos períodos distintos compiten por ella.
CREATE TABLE IF NOT EXISTS tarifas.liquidacion_ordenes (
  id uuid PRIMARY KEY,
  liquidacion_id uuid NOT NULL REFERENCES tarifas.liquidaciones(id),
  orden_id uuid NOT NULL UNIQUE REFERENCES tarifas.ordenes(id),
  viaje_id uuid,
  importe_centavos integer NOT NULL CHECK (importe_centavos >= 0),
  comision_centavos integer NOT NULL CHECK (comision_centavos >= 0),
  neto_centavos integer NOT NULL CHECK (neto_centavos >= 0),
  moneda char(3) NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  capturado_en timestamptz,
  creado_en timestamptz NOT NULL,
  -- Cada línea reparte exactamente su bruto entre comisión y neto.
  CHECK (comision_centavos + neto_centavos = importe_centavos),
  CONSTRAINT tarifas_liquidacion_ordenes_liquidacion_orden_key
    UNIQUE (liquidacion_id, orden_id)
);

CREATE INDEX IF NOT EXISTS tarifas_liquidacion_ordenes_liquidacion_idx
  ON tarifas.liquidacion_ordenes (liquidacion_id);
