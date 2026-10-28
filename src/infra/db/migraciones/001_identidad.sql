CREATE SCHEMA IF NOT EXISTS identidad;

CREATE TABLE IF NOT EXISTS identidad.usuarios (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  nombre text NOT NULL,
  rol text NOT NULL CHECK (rol IN ('pasajero', 'chofer', 'operador', 'administrador')),
  hash_contrasena text NOT NULL,
  estado text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'bloqueado')),
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS identidad.sesiones (
  id uuid PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES identidad.usuarios(id) ON DELETE CASCADE,
  refresh_hash text NOT NULL UNIQUE,
  expira_en timestamptz NOT NULL,
  creada_en timestamptz NOT NULL,
  revocada_en timestamptz
);

CREATE INDEX IF NOT EXISTS sesiones_usuario_activas_idx
  ON identidad.sesiones (usuario_id)
  WHERE revocada_en IS NULL;

CREATE TABLE IF NOT EXISTS identidad.tokens_recuperacion (
  id uuid PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES identidad.usuarios(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expira_en timestamptz NOT NULL,
  usado_en timestamptz
);

CREATE INDEX IF NOT EXISTS tokens_recuperacion_usuario_idx
  ON identidad.tokens_recuperacion (usuario_id)
  WHERE usado_en IS NULL;
