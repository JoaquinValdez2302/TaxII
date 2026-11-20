-- Panel de operación (GET /operador/viajes). El orden estable es creado_en DESC con id DESC
-- como desempate, para que el cursor-desplazamiento no repita ni salte filas entre páginas.
-- El primer índice cubre el listado sin filtro de estado (`estado=todos`); el segundo cubre
-- el filtro más frecuente por estado (`activo`, `finalizado`, `cancelado`) conservando el
-- mismo orden.
CREATE INDEX IF NOT EXISTS viajes_operacion_cola_idx
  ON viajes.viajes (creado_en DESC, id DESC);

CREATE INDEX IF NOT EXISTS viajes_operacion_estado_cola_idx
  ON viajes.viajes (estado, creado_en DESC, id DESC);

-- El filtro clienteUsuarioId del panel significa «pasajero principal o acompañante». El
-- índice resuelve la búsqueda de acompañantes por cliente y viaje (EXISTS sobre
-- viajes.pasajeros) sin recorrer la tabla completa. No se modifica el índice único parcial
-- `pasajeros_cliente_activo_idx`: ése protege Q-4 y aquí sólo se acelera la lectura.
CREATE INDEX IF NOT EXISTS viajes_pasajeros_cliente_idx
  ON viajes.pasajeros (cliente_usuario_id, viaje_id);
