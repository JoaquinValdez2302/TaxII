# Matriz de trazabilidad — Incrementos M3 y M4

M1/M2 ya contaban con casos de uso y pruebas. La matriz se extiende en cada incremento;
los demás módulos se incorporarán durante las siguientes fases.

## M3 — Conductores y vehículos

| Requisito | Operación OpenAPI | Regla / caso de uso | Pruebas |
|---|---|---|---|
| RF-3.1 | `PUT/GET /conductores/me`, `GET /conductores/{usuarioId}` | `crearOActualizarPerfil`, `obtenerPerfil`, propiedad del recurso | `tests/integracion/conductores.test.js` (flujo, roles) |
| RF-3.2 | `POST/GET /conductores/me/vehiculos`, `PATCH /conductores/me/vehiculos/{vehiculoId}` | Patente única, capacidad auto/moto, revalidación | `tests/dominio/conductores/valores.test.js`; integración M3 |
| RF-3.3 | `PUT /conductores/me/documentos/licencia`, `PUT /conductores/me/vehiculos/{vehiculoId}/documentos/{tipo}` | Metadata y vencimiento, invalidación de aprobación | Integración M3 (documentos, suspensión, reenvío) |
| RF-3.4 | `PATCH /conductores/{usuarioId}/habilitacion`, `PATCH /conductores/vehiculos/{vehiculoId}/habilitacion` | Sólo administrador, motivo y auditoría | Integración M3 (aprobación anticipada, roles, revisiones) |
| RF-3.5 | `PUT /conductores/me/disponibilidad`; puertos `evaluarCandidato`, `reservar`, `ocupar` | No participar sin identidad, vehículo y documentos aprobados/vigentes | Integración M3 (flujo y suspensión) |
| RF-3.6 | `PUT /conductores/me/disponibilidad` | Estados operativos, exclusión de reservado/ocupado, liberación segura | Integración M3 (50 reservas, ocupado, liberación) |
| RF-3.7 | `POST/GET /conductores/me/calificaciones` | M6 confirma viaje finalizado y participantes; unicidad por pasajero | Integración M3 (viaje compartido, duplicados, 503) |

## M4 — Ubicación y disponibilidad

| Requisito | Operación OpenAPI | Regla / caso de uso | Pruebas |
|---|---|---|---|
| RF-4.1 | `PUT /ubicaciones/conductores/me` | `registrarPosicion`: rol chofer, conexión por puerto M3, upsert last-write-wins | `tests/dominio/ubicacion/servicio.test.js`; `tests/integracion/ubicacion.test.js`; `tests/integracion/ubicacion-pg.test.js` (50 ingesta concurrentes) |
| RF-4.2 | `GET /ubicaciones/cercanos` (puerto interno de M5) | `buscarCercanos`: geohash + Haversine + elegibilidad M3 | `tests/dominio/ubicacion/servicio.test.js`; `tests/integracion/ubicacion.test.js` |
| RF-4.3 | `GET /ubicaciones/cercanos`; limpieza periódica | TTL `UBICACION_TTL_MS` en lectura y purga (`limpiarExpiradas`) | `tests/integracion/ubicacion-pg.test.js`; `tests/dominio/ubicacion/servicio.test.js` |
| RF-4.4 | Puertos de M3 (`consultarEstadoOperativo`, `evaluarCandidato`) | M4 no duplica disponibilidad: consulta M3 por puerto | `tests/integracion/ubicacion.test.js` (cercanos excluye no elegibles) |
| RF-4.5 | `POST /ubicaciones/geocodificar` | `geocodificar` detrás del puerto `ServicioMapas`; proveedor simulado determinista | `tests/integracion/ubicacion.test.js`; `tests/dominio/ubicacion/servicio.test.js` |
| RF-4.6 | `GET /ubicaciones/eta` | `estimarEta`: Haversine y velocidad media configurable | `tests/integracion/ubicacion.test.js`; `tests/dominio/ubicacion/valores.test.js` |
| RF-4.7 | Todas las rutas de M4 | Posición exacta sólo al titular u operador; cercanos sin coordenadas; retención acotada; sin coordenadas en logs | `tests/seguridad/ubicacion-privacidad.test.js` |

## M5 — Solicitud y despacho

| Requisito | Operación OpenAPI | Regla / caso de uso | Pruebas |
|---|---|---|---|
| RF-5.1 | `POST /despacho/estimaciones`, `POST /despacho/solicitudes` | `estimar`, `crearSolicitud`: validación de recorrido, plazas por tipo de vehículo, una sola solicitud activa por cliente | `tests/dominio/despacho/servicio.test.js`; `tests/integracion/despacho.test.js` |
| RF-5.2 | `POST /despacho/solicitudes/desde-reserva` | `crearSolicitudDesdeReserva`: idempotente por `reservaId`, índice único en `despacho.solicitudes` | `tests/dominio/despacho/servicio.test.js`; `tests/integracion/despacho.test.js` |
| RF-5.3 | `POST /despacho/solicitudes/{id}/ofertas`; puerto `buscarCercanos` de M4 | `emitirOfertas`: proximidad, elegibilidad de M3, sin repetir conductores entre rondas | `tests/dominio/despacho/servicio.test.js`; `tests/integracion/despacho.test.js` |
| RF-5.4 | `GET /despacho/ofertas/me`; tarea `vencimientos` | `procesarVencimientos`: vigencia `DESPACHO_OFERTA_TTL_MS`, vencimiento sin intervención del conductor | `tests/dominio/despacho/servicio.test.js` (vencimiento y aceptación tardía) |
| RF-5.5 | `POST /despacho/ofertas/{ofertaId}/respuesta` | `responderOferta`: oferta propia y vigente, rechazo con nueva ronda | `tests/dominio/despacho/servicio.test.js`; `tests/integracion/despacho.test.js` |
| RF-5.6 | `POST /despacho/ofertas/{ofertaId}/respuesta` | Reservar en M3 → reclamar con `SELECT ... FOR UPDATE` → compensar (ADR 4); índices únicos parciales | `tests/concurrencia/asignacion.test.js` (Q-1, Q-2, Q-3, Q-6) |
| RF-5.7 | `POST /despacho/solicitudes/{id}/cancelacion` | `cancelarSolicitud`: dueño u operador, motivo obligatorio, liberación del conductor asignado | `tests/dominio/despacho/servicio.test.js`; `tests/concurrencia/asignacion.test.js` |
| RF-5.8 | `GET /despacho/solicitudes/{id}` | `cerrarBusquedasAgotadas`: cierre como `sin_conductores` al agotar `DESPACHO_BUSQUEDA_MS` | `tests/dominio/despacho/servicio.test.js`; `tests/integracion/despacho.test.js` |
| RF-5.9 | `GET /despacho/solicitudes/{id}/eventos` | `registrarEvento` en cada transición de búsqueda, oferta, rechazo, vencimiento, aceptación y cancelación | `tests/dominio/despacho/servicio.test.js` (secuencia completa) |

### Carreras del enunciado original cubiertas por M5

| ID | Escenario | Prueba |
|---|---|---|
| Q-1 | 50 conductores aceptan la misma solicitud | `tests/concurrencia/asignacion.test.js` |
| Q-2 | Cancelación concurrente con la aceptación | `tests/concurrencia/asignacion.test.js` (carrera y ambos órdenes deterministas) |
| Q-3 | Conductor con viaje activo que intenta aceptar otro | `tests/concurrencia/asignacion.test.js` |
| Q-6 | Misma `Idempotency-Key` sobre la aceptación; dos solicitudes simultáneas del mismo cliente | `tests/concurrencia/asignacion.test.js` |

## Límite de evidencia

- Las pruebas en memoria y HTTP no sustituyen a las pruebas PostgreSQL. Estas últimas
  requieren `DATABASE_URL` y quedan disponibles en `tests/integracion/*-pg.test.js`.
  **M5 todavía no tiene su variante `-pg`**: la carrera Q-1 está demostrada sobre los
  adaptadores en memoria, cuya atomicidad se apoya en el modelo de un solo hilo de Node.js,
  y no sobre el `SELECT ... FOR UPDATE` real. Es la brecha de evidencia más importante del
  módulo y debe cerrarse antes de la defensa.
- Con adaptadores en memoria la carrera Q-2 se resuelve siempre a favor de la cancelación,
  porque el camino de aceptación atraviesa más puntos de espera. Los invariantes se verifican
  igual, y los dos órdenes posibles se cubren además con pruebas deterministas.
- La carrera del **último asiento compartido** pertenece a la variante C/M6, pendiente.
- La **tarea pesada** (500 choferes, una posición cada 2 segundos) se mide en la Fase 2
  con la versión ingenua ya implementada; la versión final depende de esas mediciones (ADR 5).
- Los endpoints no emiten eventos RabbitMQ todavía; se incorporarán al integrar TP2.

## Familia de identificadores

- `RF-x.y` y `RNF-xx`: enunciado nuevo (`docs/requisitos2.md`).
- `VC-x`: variante C de viajes compartidos.
- `Q-x`: exigencias numéricas y de proceso del enunciado original (`docs/requisitos1.pdf`).
