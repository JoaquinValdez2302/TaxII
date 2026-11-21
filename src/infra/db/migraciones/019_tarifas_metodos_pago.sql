-- M7 — Tarifas, corte 2 (ADR 11, RF-7.2): medios de pago simulados de los pasajeros.
--
-- No hay pasarela real, órdenes, cobros, reintegros ni liquidaciones. El token original nunca
-- se guarda: `token` contiene la referencia tokenizada que produce el adaptador simulado.
-- Las filas no se borran físicamente (`estado = 'eliminado'`) para que una orden futura pueda
-- conservar la referencia por identificador.

CREATE SCHEMA IF NOT EXISTS tarifas;

CREATE TABLE IF NOT EXISTS tarifas.metodos_pago (
  id uuid PRIMARY KEY,
  usuario_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('tarjeta_simulada')),
  marca text NOT NULL CHECK (char_length(marca) BETWEEN 1 AND 40),
  ultimos4 char(4) NOT NULL CHECK (ultimos4 ~ '^[0-9]{4}$'),
  token text NOT NULL CHECK (char_length(token) BETWEEN 1 AND 200),
  alias text CHECK (alias IS NULL OR char_length(alias) BETWEEN 1 AND 50),
  predeterminado boolean NOT NULL DEFAULT false,
  estado text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'eliminado')),
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  CHECK (actualizado_en >= creado_en)
);

-- Un solo método predeterminado por usuario, y sólo si está activo. Al eliminar un método se
-- limpia `predeterminado`, así que el índice parcial siempre describe la realidad publicada.
CREATE UNIQUE INDEX IF NOT EXISTS tarifas_metodos_pago_predeterminado_idx
  ON tarifas.metodos_pago (usuario_id)
  WHERE predeterminado AND estado = 'activo';

-- Listado del pasajero: sólo sus métodos activos, del más nuevo al más viejo con desempate
-- estable por id.
CREATE INDEX IF NOT EXISTS tarifas_metodos_pago_usuario_idx
  ON tarifas.metodos_pago (usuario_id, creado_en DESC, id DESC);
