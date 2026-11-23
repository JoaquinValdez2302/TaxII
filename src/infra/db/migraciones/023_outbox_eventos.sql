-- M8 — Outbox transaccional de los módulos emisores (ADR 12, decisión 2).
--
-- Cada módulo que emite eventos para M8 guarda sus mensajes en su propia tabla, insertados
-- en la MISMA transacción que el hecho de negocio (el evento de despacho, la transición del
-- viaje, la operación de pago). Un relay por módulo selecciona las filas sin publicar con
-- `FOR UPDATE SKIP LOCKED` y las publica al exchange `taxii.eventos`; la publicación fallida
-- incrementa `intentos` y reagenda `proximo_intento_en` con backoff acotado.
--
-- `datos` sólo lleva identificadores y valores no sensibles (ADR 12): nunca tokens, hashes,
-- coordenadas ni el código de inicio de un viaje. `request_id` y `traceparent` correlacionan
-- el mensaje con el pedido y la traza que originaron el evento.

CREATE SCHEMA IF NOT EXISTS despacho;

CREATE TABLE IF NOT EXISTS despacho.outbox_eventos (
  id uuid PRIMARY KEY,
  tipo text NOT NULL,
  agregado_id uuid NOT NULL,
  datos jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id text,
  traceparent text,
  creado_en timestamptz NOT NULL,
  publicado_en timestamptz,
  intentos integer NOT NULL DEFAULT 0,
  proximo_intento_en timestamptz NOT NULL,
  error text
);

-- El relay barre las filas sin publicar en el orden en que se crearon. El índice parcial
-- cubre exactamente ese predicado (`publicado_en IS NULL`).
CREATE INDEX IF NOT EXISTS despacho_outbox_pendientes_idx
  ON despacho.outbox_eventos (creado_en)
  WHERE publicado_en IS NULL;

CREATE SCHEMA IF NOT EXISTS tarifas;

CREATE TABLE IF NOT EXISTS tarifas.outbox_eventos (
  id uuid PRIMARY KEY,
  tipo text NOT NULL,
  agregado_id uuid NOT NULL,
  datos jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id text,
  traceparent text,
  creado_en timestamptz NOT NULL,
  publicado_en timestamptz,
  intentos integer NOT NULL DEFAULT 0,
  proximo_intento_en timestamptz NOT NULL,
  error text
);

CREATE INDEX IF NOT EXISTS tarifas_outbox_pendientes_idx
  ON tarifas.outbox_eventos (creado_en)
  WHERE publicado_en IS NULL;

CREATE TABLE IF NOT EXISTS viajes.outbox_eventos (
  id uuid PRIMARY KEY,
  tipo text NOT NULL,
  agregado_id uuid NOT NULL,
  datos jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id text,
  traceparent text,
  creado_en timestamptz NOT NULL,
  publicado_en timestamptz,
  intentos integer NOT NULL DEFAULT 0,
  proximo_intento_en timestamptz NOT NULL,
  error text
);

CREATE INDEX IF NOT EXISTS viajes_outbox_pendientes_idx
  ON viajes.outbox_eventos (creado_en)
  WHERE publicado_en IS NULL;
