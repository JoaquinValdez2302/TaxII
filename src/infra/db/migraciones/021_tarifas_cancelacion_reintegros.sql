-- M7 — Tarifas, corte 4a (ADR 11, adenda de reintegros): cargos de cancelación y reintegros.
--
-- El cargo de cancelación (RF-7.4) se registra como una orden más, con `tipo = 'cancelacion'`.
-- Hasta el corte 3a la tabla sólo admitía `'viaje'`, así que se amplía la restricción CHECK.
-- Los reintegros (RF-7.5) no agregan columnas: `reintegrado_centavos` y la tabla
-- `tarifas.operaciones` ya existen desde la migración 020, y `operaciones.tipo`/`estado` ya
-- contemplan `'reintegro'` y `'reintegrada'`.
--
-- El nombre de la restricción lo generó PostgreSQL al crear la tabla en 020, así que se
-- resuelve por catálogo en lugar de escribirlo a mano (mismo patrón que la migración 008):
-- evita que la migración falle si el motor la nombra de otra forma.

DO $$
DECLARE
  nombre_restriccion text;
BEGIN
  SELECT conname INTO nombre_restriccion
    FROM pg_constraint
   WHERE conrelid = 'tarifas.ordenes'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%tipo%'
     AND pg_get_constraintdef(oid) LIKE '%viaje%';

  IF nombre_restriccion IS NOT NULL THEN
    EXECUTE format('ALTER TABLE tarifas.ordenes DROP CONSTRAINT %I', nombre_restriccion);
  END IF;
END $$;

ALTER TABLE tarifas.ordenes
  ADD CONSTRAINT tarifas_ordenes_tipo_check CHECK (tipo IN ('viaje', 'cancelacion'));

-- Historial administrativo por tipo de orden (cargos de viaje y de cancelación), del más
-- reciente al más viejo con desempate estable por id. Los índices de 020 se conservan.
CREATE INDEX IF NOT EXISTS tarifas_ordenes_tipo_idx
  ON tarifas.ordenes (tipo, creado_en DESC, id);
