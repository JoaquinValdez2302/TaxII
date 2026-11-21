-- M7 — Tarifas, corte 1a (ADR 11).
--
-- Los importes se guardan en centavos enteros. La versión 1 reproduce los importes en pesos
-- que hasta ahora publicaba la configuración TARIFAS_*: 500 / 50 / 3000 para el cargo de
-- cancelación y 800 / 300 / 50 para el viaje, con moneda ARS y comisión del 20 %.
--
-- En PostgreSQL la base es la fuente de verdad de los parámetros. Las variables de entorno
-- siguen siendo los valores por omisión del adaptador en memoria y de la documentación.

CREATE SCHEMA IF NOT EXISTS tarifas;

CREATE TABLE IF NOT EXISTS tarifas.parametros (
  id uuid PRIMARY KEY,
  version integer NOT NULL UNIQUE CHECK (version >= 1),
  vigente_desde timestamptz NOT NULL,
  vigente_hasta timestamptz,
  moneda char(3) NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  cargo_cancelacion_base_centavos integer NOT NULL
    CHECK (cargo_cancelacion_base_centavos >= 0),
  cargo_cancelacion_por_km_centavos integer NOT NULL
    CHECK (cargo_cancelacion_por_km_centavos >= 0),
  cargo_cancelacion_maximo_centavos integer NOT NULL
    CHECK (cargo_cancelacion_maximo_centavos >= 0),
  viaje_base_centavos integer NOT NULL CHECK (viaje_base_centavos >= 0),
  viaje_por_km_centavos integer NOT NULL CHECK (viaje_por_km_centavos >= 0),
  viaje_por_minuto_centavos integer NOT NULL CHECK (viaje_por_minuto_centavos >= 0),
  comision_pct numeric(5, 2) NOT NULL DEFAULT 20
    CHECK (comision_pct >= 0 AND comision_pct <= 100),
  creado_en timestamptz NOT NULL,
  creado_por uuid,
  CHECK (vigente_hasta IS NULL OR vigente_hasta >= vigente_desde)
);

-- Una sola versión activa. El índice sobre la expresión constante impide que existan dos
-- filas con `vigente_hasta IS NULL`; un índice común sobre una columna nula no lo haría,
-- porque PostgreSQL considera distintos los NULL.
CREATE UNIQUE INDEX IF NOT EXISTS tarifas_parametros_vigente_idx
  ON tarifas.parametros ((vigente_hasta IS NULL))
  WHERE vigente_hasta IS NULL;

-- Los seis importes están expresados en centavos: 50 000 = 500,00 ARS.
INSERT INTO tarifas.parametros (
  id, version, vigente_desde, vigente_hasta, moneda,
  cargo_cancelacion_base_centavos, cargo_cancelacion_por_km_centavos,
  cargo_cancelacion_maximo_centavos, viaje_base_centavos, viaje_por_km_centavos,
  viaje_por_minuto_centavos, comision_pct, creado_en, creado_por
) VALUES (
  '7f3c1f9e-1a2b-4c3d-8e4f-018000000001'::uuid,
  1,
  NOW(),
  NULL,
  'ARS',
  50000,
  5000,
  300000,
  80000,
  30000,
  5000,
  20,
  NOW(),
  NULL
)
ON CONFLICT (version) DO NOTHING;

CREATE TABLE IF NOT EXISTS tarifas.cotizaciones (
  id uuid PRIMARY KEY,
  usuario_id uuid NOT NULL,
  origen_latitud double precision NOT NULL CHECK (origen_latitud BETWEEN -90 AND 90),
  origen_longitud double precision NOT NULL CHECK (origen_longitud BETWEEN -180 AND 180),
  origen_direccion text,
  destino_latitud double precision NOT NULL CHECK (destino_latitud BETWEEN -90 AND 90),
  destino_longitud double precision NOT NULL CHECK (destino_longitud BETWEEN -180 AND 180),
  destino_direccion text,
  tipo_vehiculo text CHECK (tipo_vehiculo IS NULL OR tipo_vehiculo IN ('auto', 'moto')),
  plazas integer NOT NULL CHECK (plazas BETWEEN 1 AND 6),
  accesible boolean NOT NULL DEFAULT false,
  distancia_m double precision NOT NULL CHECK (distancia_m >= 0),
  duracion_s double precision NOT NULL CHECK (duracion_s >= 0),
  importe_centavos integer NOT NULL CHECK (importe_centavos >= 0),
  moneda char(3) NOT NULL CHECK (moneda ~ '^[A-Z]{3}$'),
  desglose jsonb NOT NULL DEFAULT '{}'::jsonb,
  regla_reparto text NOT NULL,
  parametros_id uuid NOT NULL REFERENCES tarifas.parametros(id),
  version_parametros integer NOT NULL CHECK (version_parametros >= 1),
  expira_en timestamptz NOT NULL,
  creado_en timestamptz NOT NULL,
  CHECK (expira_en >= creado_en)
);

CREATE INDEX IF NOT EXISTS tarifas_cotizaciones_usuario_idx
  ON tarifas.cotizaciones (usuario_id, creado_en DESC, id DESC);
