-- Historial del conductor (GET /conductores/me/viajes). El orden estable es
-- creado_en DESC con id DESC como desempate, para que el cursor-desplazamiento no repita
-- ni salte filas entre páginas y un empate de fecha no dependa del plan de ejecución.
-- El índice cubre a la vez el filtro `conductor_usuario_id`, el orden y el desempate.
-- El índice `viajes_conductor_idx` de la migración 007 se conserva: sirve a otras lecturas
-- del conductor (por ejemplo `buscarActivoDeConductor`) sin la columna `id`.
CREATE INDEX IF NOT EXISTS viajes_conductor_historial_idx
  ON viajes.viajes (conductor_usuario_id, creado_en DESC, id DESC);
