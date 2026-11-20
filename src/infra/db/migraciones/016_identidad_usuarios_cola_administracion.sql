-- Listado administrativo de cuentas (GET /admin/usuarios): el orden estable es
-- creado_en DESC con id DESC como desempate. El primer índice permite recorrer el listado
-- sin ordenar toda la tabla; el segundo cubre los filtros más frecuentes por rol y estado
-- conservando el mismo orden.
--
-- La búsqueda por email o nombre usa ILIKE con un comodín inicial (%texto%), por lo que no
-- puede apoyarse en un índice B-tree normal. Se acepta ese recorrido acotado para el
-- volumen actual de identidad.usuarios y para no agregar la dependencia de pg_trgm; si el
-- volumen crece, el siguiente paso es un índice GIN con pg_trgm.
CREATE INDEX IF NOT EXISTS identidad_usuarios_cola_idx
  ON identidad.usuarios (creado_en DESC, id DESC);

CREATE INDEX IF NOT EXISTS identidad_usuarios_rol_estado_cola_idx
  ON identidad.usuarios (rol, estado, creado_en DESC, id DESC);
