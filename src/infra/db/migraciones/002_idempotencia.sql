CREATE TABLE IF NOT EXISTS identidad.idempotencia (
  id uuid PRIMARY KEY,
  alcance text NOT NULL,
  clave text NOT NULL,
  huella text NOT NULL,
  estado text NOT NULL CHECK (estado IN ('en_proceso', 'completada')),
  estado_http integer,
  respuesta jsonb,
  creada_en timestamptz NOT NULL,
  actualizada_en timestamptz NOT NULL,
  expira_en timestamptz NOT NULL,
  UNIQUE (alcance, clave)
);

CREATE INDEX IF NOT EXISTS idempotencia_expira_idx
  ON identidad.idempotencia (expira_en);
