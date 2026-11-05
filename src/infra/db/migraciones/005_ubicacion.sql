CREATE SCHEMA IF NOT EXISTS ubicacion;

CREATE TABLE ubicacion.posiciones_vigentes (
  conductor_usuario_id uuid PRIMARY KEY,
  latitud double precision NOT NULL CHECK (latitud BETWEEN -90 AND 90),
  longitud double precision NOT NULL CHECK (longitud BETWEEN -180 AND 180),
  exactitud_m double precision CHECK (exactitud_m IS NULL OR exactitud_m >= 0),
  rumbo double precision CHECK (rumbo IS NULL OR (rumbo >= 0 AND rumbo < 360)),
  geohash text NOT NULL,
  registrada_en timestamptz NOT NULL,
  recibida_en timestamptz NOT NULL
);

CREATE INDEX ubicacion_vigentes_geohash_idx
  ON ubicacion.posiciones_vigentes(geohash);

CREATE TABLE ubicacion.historial_posiciones (
  id uuid PRIMARY KEY,
  conductor_usuario_id uuid NOT NULL,
  latitud double precision NOT NULL CHECK (latitud BETWEEN -90 AND 90),
  longitud double precision NOT NULL CHECK (longitud BETWEEN -180 AND 180),
  exactitud_m double precision CHECK (exactitud_m IS NULL OR exactitud_m >= 0),
  rumbo double precision CHECK (rumbo IS NULL OR (rumbo >= 0 AND rumbo < 360)),
  geohash text NOT NULL,
  registrada_en timestamptz NOT NULL,
  recibida_en timestamptz NOT NULL
);

CREATE INDEX ubicacion_historial_conductor_idx
  ON ubicacion.historial_posiciones(conductor_usuario_id, registrada_en DESC);
