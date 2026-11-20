-- Cierre de la solicitud al terminar el viaje (RF-6.5). M6 completa la solicitud a través
-- del puerto de M5; `completada` es un estado terminal distinto de `cancelada`, porque el
-- viaje sí se prestó. Sin este estado la solicitud quedaba `asignada` para siempre y el
-- índice parcial `despacho_conductor_asignado_idx` impedía asignarle otro viaje al conductor.
--
-- Los índices parciales de 006 no se tocan: `despacho_solicitud_activa_idx` y
-- `despacho_conductor_asignado_idx` filtran por `buscando`/`asignada`, de modo que
-- `completada` queda fuera de ambos y libera al cliente y al conductor sin cambios de esquema.
--
-- El nombre de la restricción lo generó PostgreSQL al crear la tabla en 006, así que se
-- resuelve por catálogo en lugar de escribirlo a mano, igual que en 008.
DO $$
DECLARE
  nombre_restriccion text;
BEGIN
  SELECT conname INTO nombre_restriccion
    FROM pg_constraint
   WHERE conrelid = 'despacho.solicitudes'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%sin_conductores%';

  IF nombre_restriccion IS NOT NULL THEN
    EXECUTE format('ALTER TABLE despacho.solicitudes DROP CONSTRAINT %I', nombre_restriccion);
  END IF;
END $$;

ALTER TABLE despacho.solicitudes
  ADD CONSTRAINT solicitudes_estado_check CHECK (estado IN (
    'buscando', 'asignada', 'cancelada', 'sin_conductores', 'completada'
  ));

-- La bitácora también debe admitir el cierre por finalización del viaje. La restricción
-- vigente es la de 008, que termina en `solicitud_reabierta`.
DO $$
DECLARE
  nombre_restriccion text;
BEGIN
  SELECT conname INTO nombre_restriccion
    FROM pg_constraint
   WHERE conrelid = 'despacho.eventos'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%solicitud_reabierta%';

  IF nombre_restriccion IS NOT NULL THEN
    EXECUTE format('ALTER TABLE despacho.eventos DROP CONSTRAINT %I', nombre_restriccion);
  END IF;
END $$;

ALTER TABLE despacho.eventos
  ADD CONSTRAINT eventos_tipo_check CHECK (tipo IN (
    'solicitud_creada', 'busqueda_iniciada', 'oferta_emitida', 'oferta_aceptada',
    'oferta_rechazada', 'oferta_vencida', 'solicitud_asignada', 'solicitud_cancelada',
    'busqueda_agotada', 'solicitud_reabierta', 'solicitud_completada'
  ));
