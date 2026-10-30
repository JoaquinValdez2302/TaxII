CREATE SCHEMA IF NOT EXISTS clientes;

CREATE TABLE IF NOT EXISTS clientes.perfiles (
  id uuid PRIMARY KEY,
  usuario_id uuid NOT NULL UNIQUE,
  telefono text,
  fecha_nacimiento date,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS clientes.direcciones (
  id uuid PRIMARY KEY,
  cliente_id uuid NOT NULL REFERENCES clientes.perfiles(id) ON DELETE CASCADE,
  etiqueta text NOT NULL,
  direccion text NOT NULL,
  tipo text NOT NULL DEFAULT 'ambos' CHECK (tipo IN ('origen', 'destino', 'ambos')),
  latitud double precision,
  longitud double precision,
  favorita boolean NOT NULL DEFAULT false,
  ultimo_uso_en timestamptz,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  CHECK ((latitud IS NULL) = (longitud IS NULL)),
  CHECK (latitud IS NULL OR (latitud BETWEEN -90 AND 90)),
  CHECK (longitud IS NULL OR (longitud BETWEEN -180 AND 180))
);

CREATE UNIQUE INDEX IF NOT EXISTS direcciones_cliente_etiqueta_unica_idx
  ON clientes.direcciones (cliente_id, lower(etiqueta));

CREATE INDEX IF NOT EXISTS direcciones_cliente_idx
  ON clientes.direcciones (cliente_id);

CREATE TABLE IF NOT EXISTS clientes.preferencias (
  cliente_id uuid PRIMARY KEY REFERENCES clientes.perfiles(id) ON DELETE CASCADE,
  tipo_vehiculo text NOT NULL DEFAULT 'cualquiera'
    CHECK (tipo_vehiculo IN ('auto', 'moto', 'cualquiera')),
  canal_comunicacion text NOT NULL DEFAULT 'email'
    CHECK (canal_comunicacion IN ('email', 'push', 'sms')),
  requiere_accesibilidad boolean NOT NULL DEFAULT false,
  detalle_accesibilidad text,
  actualizado_en timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS clientes.calificaciones (
  id uuid PRIMARY KEY,
  cliente_id uuid NOT NULL REFERENCES clientes.perfiles(id) ON DELETE CASCADE,
  viaje_id uuid NOT NULL,
  conductor_id uuid NOT NULL,
  puntaje integer NOT NULL CHECK (puntaje BETWEEN 1 AND 5),
  comentario text,
  creado_en timestamptz NOT NULL,
  UNIQUE (cliente_id, viaje_id)
);

CREATE INDEX IF NOT EXISTS calificaciones_cliente_idx
  ON clientes.calificaciones (cliente_id, creado_en DESC);
