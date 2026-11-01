CREATE SCHEMA IF NOT EXISTS conductores;

CREATE TABLE conductores.perfiles (
  id uuid PRIMARY KEY,
  usuario_id uuid NOT NULL UNIQUE,
  telefono text,
  biografia text,
  estado_habilitacion text NOT NULL DEFAULT 'pendiente'
    CHECK (estado_habilitacion IN ('pendiente', 'observado', 'habilitado', 'suspendido', 'rechazado')),
  motivo_habilitacion text,
  estado_operativo text NOT NULL DEFAULT 'desconectado'
    CHECK (estado_operativo IN ('desconectado', 'no_disponible', 'disponible', 'reservado', 'ocupado')),
  vehiculo_activo_id uuid,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL
);

CREATE TABLE conductores.vehiculos (
  id uuid PRIMARY KEY,
  conductor_id uuid NOT NULL REFERENCES conductores.perfiles(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('auto', 'moto')),
  patente text NOT NULL UNIQUE,
  marca text NOT NULL,
  modelo text NOT NULL,
  anio integer NOT NULL CHECK (anio BETWEEN 1980 AND 2100),
  capacidad_pasajeros integer NOT NULL CHECK
    ((tipo = 'moto' AND capacidad_pasajeros = 1) OR
     (tipo = 'auto' AND capacidad_pasajeros BETWEEN 1 AND 6)),
  accesible boolean NOT NULL DEFAULT false,
  estado_habilitacion text NOT NULL DEFAULT 'pendiente'
    CHECK (estado_habilitacion IN ('pendiente', 'observado', 'habilitado', 'suspendido', 'rechazado')),
  motivo_habilitacion text,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  CHECK (tipo <> 'moto' OR accesible = false)
);

CREATE INDEX conductores_vehiculos_dueno_idx ON conductores.vehiculos(conductor_id);

CREATE TABLE conductores.documentos (
  id uuid PRIMARY KEY,
  conductor_id uuid NOT NULL REFERENCES conductores.perfiles(id) ON DELETE CASCADE,
  vehiculo_id uuid REFERENCES conductores.vehiculos(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('licencia', 'seguro', 'cedula')),
  referencia text NOT NULL,
  vence_en date NOT NULL,
  actualizado_en timestamptz NOT NULL,
  CHECK ((tipo = 'licencia' AND vehiculo_id IS NULL) OR
         (tipo IN ('seguro', 'cedula') AND vehiculo_id IS NOT NULL))
);

CREATE UNIQUE INDEX conductores_documento_licencia_idx
  ON conductores.documentos(conductor_id, tipo) WHERE vehiculo_id IS NULL;
CREATE UNIQUE INDEX conductores_documento_vehiculo_idx
  ON conductores.documentos(vehiculo_id, tipo) WHERE vehiculo_id IS NOT NULL;

CREATE TABLE conductores.revisiones (
  id uuid PRIMARY KEY,
  conductor_id uuid NOT NULL REFERENCES conductores.perfiles(id) ON DELETE CASCADE,
  vehiculo_id uuid REFERENCES conductores.vehiculos(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL,
  estado_anterior text NOT NULL,
  estado_nuevo text NOT NULL,
  motivo text NOT NULL,
  creado_en timestamptz NOT NULL
);

CREATE INDEX conductores_revisiones_idx
  ON conductores.revisiones(conductor_id, creado_en DESC);

CREATE TABLE conductores.calificaciones_clientes (
  id uuid PRIMARY KEY,
  conductor_id uuid NOT NULL REFERENCES conductores.perfiles(id) ON DELETE CASCADE,
  viaje_id uuid NOT NULL,
  cliente_usuario_id uuid NOT NULL,
  puntaje integer NOT NULL CHECK (puntaje BETWEEN 1 AND 5),
  comentario text,
  creado_en timestamptz NOT NULL,
  UNIQUE(conductor_id, viaje_id, cliente_usuario_id)
);

CREATE INDEX conductores_calificaciones_idx
  ON conductores.calificaciones_clientes(conductor_id, creado_en DESC);

CREATE INDEX conductores_disponibles_idx
  ON conductores.perfiles(vehiculo_activo_id)
  WHERE estado_operativo = 'disponible' AND estado_habilitacion = 'habilitado';
