-- Cola de habilitación (GET /admin/conductores): el orden estable es creado_en ASC con
-- id como desempate. Este índice permite recorrer la cola sin ordenar toda la tabla, incluso
-- cuando se aplican los filtros opcionales de habilitación u operación.
CREATE INDEX IF NOT EXISTS conductores_perfiles_cola_idx
  ON conductores.perfiles (creado_en, id);
