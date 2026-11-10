-- Variante C (ADR 9). La capacidad se congela al abrir el viaje para que un cambio posterior
-- del vehículo no altere un viaje en curso. Los viajes existentes quedan con una plaza.
ALTER TABLE viajes.viajes
  ADD COLUMN capacidad_pasajeros integer NOT NULL DEFAULT 1
  CHECK (capacidad_pasajeros >= 1);

CREATE TABLE viajes.pasajeros (
  id uuid PRIMARY KEY,
  viaje_id uuid NOT NULL REFERENCES viajes.viajes(id) ON DELETE CASCADE,
  cliente_usuario_id uuid NOT NULL,
  origen_latitud double precision NOT NULL CHECK (origen_latitud BETWEEN -90 AND 90),
  origen_longitud double precision NOT NULL CHECK (origen_longitud BETWEEN -180 AND 180),
  origen_direccion text,
  destino_latitud double precision NOT NULL CHECK (destino_latitud BETWEEN -90 AND 90),
  destino_longitud double precision NOT NULL CHECK (destino_longitud BETWEEN -180 AND 180),
  destino_direccion text,
  estado text NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'cancelado')),
  desvio_metros double precision NOT NULL CHECK (desvio_metros >= 0),
  demora_segundos double precision NOT NULL CHECK (demora_segundos >= 0),
  precio_importe numeric(12, 2) NOT NULL CHECK (precio_importe >= 0),
  precio_moneda text NOT NULL,
  precio_origen text NOT NULL,
  regla_reparto text NOT NULL,
  precio_detalle jsonb NOT NULL DEFAULT '{}'::jsonb,
  incorporado_en timestamptz NOT NULL,
  creado_en timestamptz NOT NULL,
  actualizado_en timestamptz NOT NULL,
  UNIQUE (viaje_id, cliente_usuario_id)
);

-- Un cliente no puede estar en dos viajes compartidos activos a la vez. El índice parcial es
-- la garantía de última instancia de Q-4, junto con el bloqueo de la fila del viaje (ADR 9).
CREATE UNIQUE INDEX pasajeros_cliente_activo_idx
  ON viajes.pasajeros(cliente_usuario_id)
  WHERE estado = 'activo';

CREATE INDEX pasajeros_viaje_idx
  ON viajes.pasajeros(viaje_id, incorporado_en);

-- La incorporación de un acompañante también alimenta el SSE y el historial no destructivo.
ALTER TABLE viajes.transiciones DROP CONSTRAINT IF EXISTS transiciones_tipo_check;
ALTER TABLE viajes.transiciones ADD CONSTRAINT transiciones_tipo_check CHECK (tipo IN (
  'viaje_creado', 'conductor_arribo', 'codigo_emitido', 'intento_fallido',
  'viaje_iniciado', 'viaje_finalizado', 'viaje_cancelado', 'pasajero_incorporado'
));
