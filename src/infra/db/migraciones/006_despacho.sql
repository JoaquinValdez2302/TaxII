CREATE SCHEMA IF NOT EXISTS despacho;

CREATE TABLE despacho.solicitudes (
  id uuid PRIMARY KEY,
  cliente_usuario_id uuid NOT NULL,
  reserva_id uuid UNIQUE,
  origen_latitud double precision NOT NULL CHECK (origen_latitud BETWEEN -90 AND 90),
  origen_longitud double precision NOT NULL CHECK (origen_longitud BETWEEN -180 AND 180),
  origen_direccion text,
  destino_latitud double precision NOT NULL CHECK (destino_latitud BETWEEN -90 AND 90),
  destino_longitud double precision NOT NULL CHECK (destino_longitud BETWEEN -180 AND 180),
  destino_direccion text,
  tipo_vehiculo text CHECK (tipo_vehiculo IS NULL OR tipo_vehiculo IN ('auto', 'moto')),
  plazas integer NOT NULL CHECK (plazas BETWEEN 1 AND 6),
  accesible boolean NOT NULL DEFAULT false,
  estado text NOT NULL
    CHECK (estado IN ('buscando', 'asignada', 'cancelada', 'sin_conductores')),
  conductor_usuario_id uuid,
  vehiculo_id uuid,
  distancia_estimada_m double precision NOT NULL CHECK (distancia_estimada_m >= 0),
  duracion_estimada_s double precision NOT NULL CHECK (duracion_estimada_s >= 0),
  busca_hasta timestamptz NOT NULL,
  asignada_en timestamptz,
  cerrada_en timestamptz,
  motivo_cierre text,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  CHECK (estado <> 'asignada' OR
         (conductor_usuario_id IS NOT NULL AND vehiculo_id IS NOT NULL)),
  CHECK (tipo_vehiculo <> 'moto' OR plazas = 1)
);

-- Un cliente no puede tener dos solicitudes activas, ni siquiera enviando dos
-- peticiones simultáneas (ADR 4, defensa en profundidad).
CREATE UNIQUE INDEX despacho_solicitud_activa_idx
  ON despacho.solicitudes(cliente_usuario_id)
  WHERE estado IN ('buscando', 'asignada');

-- Un conductor no puede figurar asignado a dos solicitudes a la vez (Q-3).
CREATE UNIQUE INDEX despacho_conductor_asignado_idx
  ON despacho.solicitudes(conductor_usuario_id)
  WHERE estado = 'asignada';

CREATE INDEX despacho_solicitudes_cliente_idx
  ON despacho.solicitudes(cliente_usuario_id, creado_en DESC);

CREATE INDEX despacho_solicitudes_busqueda_idx
  ON despacho.solicitudes(busca_hasta)
  WHERE estado = 'buscando';

CREATE TABLE despacho.ofertas (
  id uuid PRIMARY KEY,
  solicitud_id uuid NOT NULL REFERENCES despacho.solicitudes(id) ON DELETE CASCADE,
  conductor_usuario_id uuid NOT NULL,
  vehiculo_id uuid NOT NULL,
  estado text NOT NULL DEFAULT 'ofrecida'
    CHECK (estado IN ('ofrecida', 'aceptada', 'rechazada', 'vencida', 'descartada')),
  distancia_metros double precision NOT NULL CHECK (distancia_metros >= 0),
  eta_segundos double precision NOT NULL CHECK (eta_segundos >= 0),
  vence_en timestamptz NOT NULL,
  creado_en timestamptz NOT NULL,
  respondida_en timestamptz,
  UNIQUE (solicitud_id, conductor_usuario_id)
);

-- Una sola oferta aceptada por solicitud: el invariante de RF-5.6 vive también en el esquema.
CREATE UNIQUE INDEX despacho_oferta_aceptada_idx
  ON despacho.ofertas(solicitud_id)
  WHERE estado = 'aceptada';

CREATE INDEX despacho_ofertas_conductor_idx
  ON despacho.ofertas(conductor_usuario_id, estado);

CREATE INDEX despacho_ofertas_vigencia_idx
  ON despacho.ofertas(vence_en)
  WHERE estado = 'ofrecida';

CREATE TABLE despacho.eventos (
  id uuid PRIMARY KEY,
  solicitud_id uuid NOT NULL REFERENCES despacho.solicitudes(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN (
    'solicitud_creada', 'busqueda_iniciada', 'oferta_emitida', 'oferta_aceptada',
    'oferta_rechazada', 'oferta_vencida', 'solicitud_asignada', 'solicitud_cancelada',
    'busqueda_agotada'
  )),
  actor_usuario_id uuid,
  datos jsonb NOT NULL DEFAULT '{}'::jsonb,
  creado_en timestamptz NOT NULL
);

CREATE INDEX despacho_eventos_idx
  ON despacho.eventos(solicitud_id, creado_en);
