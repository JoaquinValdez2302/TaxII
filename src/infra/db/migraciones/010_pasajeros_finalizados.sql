-- Un acompañante de un viaje finalizado no se cancela: su participación terminó bien.
-- Distinguirlo de `cancelado` permite conservar participantes para historial y calificación
-- sin que el índice único parcial lo siga bloqueando (ADR 9, decisión 5).
ALTER TABLE viajes.pasajeros DROP CONSTRAINT IF EXISTS pasajeros_estado_check;
ALTER TABLE viajes.pasajeros ADD CONSTRAINT pasajeros_estado_check
  CHECK (estado IN ('activo', 'finalizado', 'cancelado'));
