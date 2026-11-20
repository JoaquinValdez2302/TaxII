-- Cola de habilitación de vehículos (GET /admin/vehiculos): el orden estable es
-- creado_en ASC con id como desempate. El primer índice permite recorrer la cola sin
-- ordenar toda la tabla; el segundo cubre el filtro más frecuente por estado de
-- habilitación conservando el mismo orden.
CREATE INDEX IF NOT EXISTS conductores_vehiculos_cola_idx
  ON conductores.vehiculos (creado_en, id);

CREATE INDEX IF NOT EXISTS conductores_vehiculos_estado_cola_idx
  ON conductores.vehiculos (estado_habilitacion, creado_en, id);
