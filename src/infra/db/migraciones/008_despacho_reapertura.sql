-- RF-6.7: la cancelación del conductor devuelve la solicitud al despacho, y esa reapertura
-- debe quedar en la bitácora de M5. Amplía la restricción de tipos de evento (ADR 8).
--
-- El nombre de la restricción lo generó PostgreSQL al crear la tabla en 006, así que se
-- resuelve por catálogo en lugar de escribirlo a mano: evita que la migración falle si la
-- versión del motor lo nombra de otra forma.
DO $$
DECLARE
  nombre_restriccion text;
BEGIN
  SELECT conname INTO nombre_restriccion
    FROM pg_constraint
   WHERE conrelid = 'despacho.eventos'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%solicitud_creada%';

  IF nombre_restriccion IS NOT NULL THEN
    EXECUTE format('ALTER TABLE despacho.eventos DROP CONSTRAINT %I', nombre_restriccion);
  END IF;
END $$;

ALTER TABLE despacho.eventos
  ADD CONSTRAINT eventos_tipo_check CHECK (tipo IN (
    'solicitud_creada', 'busqueda_iniciada', 'oferta_emitida', 'oferta_aceptada',
    'oferta_rechazada', 'oferta_vencida', 'solicitud_asignada', 'solicitud_cancelada',
    'busqueda_agotada', 'solicitud_reabierta'
  ));
