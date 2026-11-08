CREATE SCHEMA IF NOT EXISTS viajes;

CREATE TABLE viajes.viajes (
  id uuid PRIMARY KEY,
  solicitud_id uuid NOT NULL UNIQUE,
  cliente_usuario_id uuid NOT NULL,
  conductor_usuario_id uuid NOT NULL,
  vehiculo_id uuid NOT NULL,
  origen_latitud double precision NOT NULL CHECK (origen_latitud BETWEEN -90 AND 90),
  origen_longitud double precision NOT NULL CHECK (origen_longitud BETWEEN -180 AND 180),
  origen_direccion text,
  destino_latitud double precision NOT NULL CHECK (destino_latitud BETWEEN -90 AND 90),
  destino_longitud double precision NOT NULL CHECK (destino_longitud BETWEEN -180 AND 180),
  destino_direccion text,
  estado text NOT NULL
    CHECK (estado IN ('asignado', 'arribado', 'en_curso', 'finalizado', 'cancelado')),
  distancia_estimada_m double precision NOT NULL CHECK (distancia_estimada_m >= 0),
  duracion_estimada_s double precision NOT NULL CHECK (duracion_estimada_s >= 0),
  distancia_recorrida_m double precision CHECK (distancia_recorrida_m >= 0),
  duracion_recorrida_s double precision CHECK (duracion_recorrida_s >= 0),
  observaciones text,
  -- Sólo el hash SHA-256 del código de inicio; nunca el código en claro (ADR 8).
  codigo_hash text,
  codigo_emitido boolean NOT NULL DEFAULT false,
  intentos_codigo integer NOT NULL DEFAULT 0 CHECK (intentos_codigo >= 0),
  inicio_bloqueado boolean NOT NULL DEFAULT false,
  arribado_en timestamptz,
  iniciado_en timestamptz,
  finalizado_en timestamptz,
  cancelado_en timestamptz,
  cancelado_por text CHECK (cancelado_por IS NULL OR cancelado_por IN ('cliente', 'conductor', 'operador')),
  motivo_cancelacion text,
  cargo_cancelacion jsonb,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  CHECK (estado <> 'finalizado' OR
         (finalizado_en IS NOT NULL AND distancia_recorrida_m IS NOT NULL)),
  CHECK (estado <> 'cancelado' OR
         (cancelado_en IS NOT NULL AND cancelado_por IS NOT NULL AND motivo_cancelacion IS NOT NULL)),
  CHECK (estado NOT IN ('en_curso', 'finalizado') OR iniciado_en IS NOT NULL)
);

-- Un cliente no puede tener dos viajes activos a la vez.
CREATE UNIQUE INDEX viajes_cliente_activo_idx
  ON viajes.viajes(cliente_usuario_id)
  WHERE estado IN ('asignado', 'arribado', 'en_curso');

-- Un conductor tampoco (Q-3 visto desde M6).
CREATE UNIQUE INDEX viajes_conductor_activo_idx
  ON viajes.viajes(conductor_usuario_id)
  WHERE estado IN ('asignado', 'arribado', 'en_curso');

CREATE INDEX viajes_cliente_idx
  ON viajes.viajes(cliente_usuario_id, creado_en DESC);

CREATE INDEX viajes_conductor_idx
  ON viajes.viajes(conductor_usuario_id, creado_en DESC);

-- Historial no destructivo (RF-6.8): sólo se inserta, nunca se actualiza ni se borra.
-- `secuencia` es monótona por viaje y es el `id` de los eventos SSE (Last-Event-ID).
CREATE TABLE viajes.transiciones (
  id uuid PRIMARY KEY,
  viaje_id uuid NOT NULL REFERENCES viajes.viajes(id) ON DELETE CASCADE,
  secuencia integer NOT NULL CHECK (secuencia > 0),
  tipo text NOT NULL CHECK (tipo IN (
    'viaje_creado', 'conductor_arribo', 'codigo_emitido', 'intento_fallido',
    'viaje_iniciado', 'viaje_finalizado', 'viaje_cancelado'
  )),
  estado_anterior text,
  estado_nuevo text NOT NULL,
  actor_usuario_id uuid,
  actor_rol text,
  motivo text,
  datos jsonb NOT NULL DEFAULT '{}'::jsonb,
  creado_en timestamptz NOT NULL,
  UNIQUE (viaje_id, secuencia)
);

CREATE INDEX viajes_transiciones_idx
  ON viajes.transiciones(viaje_id, secuencia);
