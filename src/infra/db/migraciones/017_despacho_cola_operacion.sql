-- Cola de operación de solicitudes (GET /operador/solicitudes). El orden estable es
-- creado_en ASC con id ASC como desempate: se atienden primero las búsquedas más antiguas y
-- el cursor-desplazamiento no repite ni salta filas entre páginas.
--
-- El primer índice cubre el listado sin filtro de estado (`estado=todas`), que además de las
-- solicitudes abiertas incluye las terminales. El segundo cubre el filtro más frecuente por
-- estado (`buscando`, `asignada`, `sin_conductores`, `cancelada` y el grupo `activas`, que
-- PostgreSQL resuelve con dos búsquedas sobre el mismo índice) conservando el mismo orden.
CREATE INDEX IF NOT EXISTS despacho_solicitudes_cola_operacion_idx
  ON despacho.solicitudes (creado_en ASC, id ASC);

CREATE INDEX IF NOT EXISTS despacho_solicitudes_estado_cola_operacion_idx
  ON despacho.solicitudes (estado, creado_en ASC, id ASC);

-- Los conteos `ofertasEmitidas` y `ofertasVigentes` son subconsultas correlacionadas por
-- solicitud. Este índice resuelve ambas sin recorrer `despacho.ofertas`: cuenta todas las
-- ofertas de la solicitud y, con el estado y la vigencia, sólo las que siguen `ofrecida`.
-- No se toca `despacho_ofertas_vigencia_idx` (parcial por `vence_en`), que sirve al
-- vencimiento masivo y no al conteo por solicitud.
CREATE INDEX IF NOT EXISTS despacho_ofertas_solicitud_estado_idx
  ON despacho.ofertas (solicitud_id, estado, vence_en);
