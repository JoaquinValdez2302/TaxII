# Matriz de trazabilidad — Incrementos M3, M4, M5, M6, M7 y M8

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

## M6 — Viajes y ciclo de vida

| Requisito | Operación OpenAPI | Regla / caso de uso | Pruebas |
|---|---|---|---|
| RF-6.1 | `POST /viajes` | `crearViaje`; tabla única `TRANSICIONES` en `modelos.js`; idempotencia por `solicitudId` con índice único | `tests/dominio/viajes/servicio.test.js`; `tests/integracion/viajes.test.js`; `tests/integracion/viajes-pg.test.js` |
| RF-6.2 | `GET /viajes/{viajeId}`, `GET /viajes/me/activo` | `obtenerViaje`, `obtenerViajeActivo`: autorización por pertenencia, no sólo por rol | `tests/dominio/viajes/servicio.test.js`; `tests/integracion/viajes.test.js` (autorización) |
| RF-6.3 | `POST /viajes/{viajeId}/arribo` | `declararArribo`: sólo el conductor asignado, sólo desde `asignado`, `UPDATE` condicional | `tests/dominio/viajes/servicio.test.js`; `tests/integracion/viajes-pg.test.js` (20 arribos simultáneos) |
| RF-6.4 | `POST /viajes/{viajeId}/codigo-verificacion`, `POST /viajes/{viajeId}/inicio` | `emitirCodigoVerificacion` (sólo el cliente) e `iniciarViaje`: hash SHA-256, un solo uso, límite de intentos | `tests/dominio/viajes/servicio.test.js` (emisión, invalidación, bloqueo); `tests/integracion/viajes-pg.test.js` (hash en base) |
| RF-6.5 | `POST /viajes/{viajeId}/finalizacion` | `finalizarViaje`: validación de recorrido, duración derivada, liberación del conductor | `tests/dominio/viajes/servicio.test.js`; `tests/integracion/viajes.test.js` |
| RF-6.6 | `POST /viajes/{viajeId}/cancelacion-cliente`, `.../cancelacion-operador` | `evaluarCargoCancelacion` + puerto `ServicioTarifas` (M7); sólo el operador cancela en curso | `tests/dominio/viajes/servicio.test.js` (con y sin cargo); `tests/integracion/viajes.test.js`; `tests/integracion/m6-tarifas.test.js` |
| RF-6.7 | `POST /viajes/{viajeId}/cancelacion-conductor` | `cancelarPorConductor` + `reabrirSolicitud` de M5; evento `solicitud_reabierta` | `tests/dominio/viajes/servicio.test.js`; `tests/integracion/viajes.test.js`; `tests/integracion/viajes-pg.test.js` |
| RF-6.8 | `GET /viajes/{viajeId}/transiciones` | `registrarTransicion`: tabla de sólo inserción, secuencia monótona por viaje | `tests/dominio/viajes/servicio.test.js` (secuencia e intentos fallidos); `tests/integracion/viajes-pg.test.js` |
| VC-1 y VC-2 | `POST /viajes/{id}/pasajeros/cotizacion` | `calcularCompatibilidad` con `ServicioMapas`: desvío y demora con límites configurables | `tests/integracion/viajes-compartidos.test.js` (ruta incompatible) |
| VC-3 | `POST /viajes/{id}/pasajeros` | Capacidad congelada al abrir el viaje y conteo bajo `SELECT ... FOR UPDATE` | `tests/integracion/viajes-compartidos.test.js`; `tests/integracion/viajes-pg.test.js` (Q-4) |
| VC-4 | Cotización e incorporación | `ServicioTarifas.estimarViajeCompartido` (M7): base + km + minuto, reparto en partes iguales y `origen: 'tarifas'` | `tests/integracion/viajes-compartidos.test.js`; `tests/integracion/viajes-pg.test.js`; `tests/integracion/m6-tarifas.test.js`; `tests/dominio/tarifas/cotizaciones.test.js` |
| VC-5 | `POST /viajes/{id}/pasajeros` | Sólo `asignado` o `arribado`; `en_curso` responde `INCORPORACION_NO_PERMITIDA` | `tests/integracion/viajes-compartidos.test.js`; `tests/integracion/viajes-pg.test.js` (Q-5) |
| VC-6 | `POST /viajes/{id}/pasajeros` | `Idempotency-Key` con alcance por viaje | `tests/integracion/viajes-compartidos.test.js` (reintento no duplica) |
| VC-7 | `GET /viajes/{id}/pasajeros`, historial y calificaciones | Principal más acompañantes; participantes y viaje activo incluyen al acompañante | `tests/integracion/viajes-compartidos.test.js` |

### Requisitos de otros módulos que M6 desbloquea

Estas tres operaciones estaban implementadas desde M2 y M3 pero respondían `503`, porque el
puerto `ServicioViajes` apuntaba al adaptador `no disponible`. Al cablear M6 pasan a funcionar
sin cambios en el dominio de M2 ni de M3, lo que es la evidencia concreta de que los puertos
estaban bien trazados.

| Requisito | Operación OpenAPI | Qué cambia |
|---|---|---|
| RF-2.5 | `GET /clientes/me/viajes` | Historial real de viajes del cliente, con cursor |
| RF-2.6 | `POST /clientes/me/calificaciones` | El cliente califica al conductor de un viaje finalizado propio |
| RF-3.7 | `POST /conductores/me/calificaciones` | El conductor califica a los pasajeros del viaje finalizado |

Prueba: `tests/integracion/viajes.test.js`, caso «M6 desbloquea M2 y M3».

### Decisiones de diseño asociadas

| Decisión | Dónde | Por qué |
|---|---|---|
| Máquina de estados como dato, no como condicionales | `src/dominio/viajes/modelos.js` | ADR 8, decisión 1 |
| Código de inicio emitido por el cliente y guardado hasheado | `src/dominio/viajes/valores.js` | ADR 8, decisión 2 |
| M6 decide el cargo, M7 calcula el importe | `evaluarCargoCancelacion` + `ServicioTarifas` | ADR 8, decisión 3 y adenda M7 |
| Reapertura de la solicitud en M5 | `reabrirSolicitud` | ADR 8, decisión 4 |
| SSE con recuperación desde el historial | `GET /viajes/{id}/eventos` | ADR 8, decisión 5 |
| Referencia diferida para romper el ciclo M3 → M6 → M3 | `composicion.js` | ADR 8, decisión 6 |
| El viaje lo arrastra M6, no lo empuja M5 | `POST /viajes` | ADR 8, decisión 7 |

## M7 — Tarifas (cortes 1a, 1b, 2, 3a, 3b, 4a, 4b, 5a y 5b)

| Requisito | Operación | Regla / caso de uso | Pruebas |
|---|---|---|---|
| RF-7.1 | `cotizarViaje`, `obtenerCotizacionTarifa`, `obtenerParametrosTarifarios`, `reemplazarParametrosTarifarios` (`POST /tarifas/cotizaciones`, `GET /tarifas/cotizaciones/{cotizacionId}`, `GET` y `PUT /admin/tarifas/parametros`) | `crearServicioTarifas`: parámetros versionados en `tarifas.parametros`, cotización en `tarifas.cotizaciones` con `ServicioMapas.estimarRuta`, fórmula base + km + minuto, mínimo igual a la base, TTL `TARIFAS_COTIZACION_TTL_MS`, reemplazo sólo de administrador, `Idempotency-Key` por dueño/administrador y reparto exacto en centavos | `tests/dominio/tarifas/cotizaciones.test.js`; `tests/integracion/tarifas.test.js`; `tests/seguridad/tarifas.test.js`; `tests/integracion/tarifas-pg.test.js`; `tests/integracion/tarifas-http-pg.test.js`; `tests/integracion/m6-tarifas.test.js` |
| RF-7.2 | `registrarMetodoPago`, `listarMetodosPago`, `actualizarMetodoPago`, `eliminarMetodoPago` (`POST`/`GET /tarifas/me/metodos-pago`, `PATCH`/`DELETE /tarifas/me/metodos-pago/{metodoId}`) | Medios de pago **simulados** en `tarifas.metodos_pago`: tokenizador local que sólo persiste una referencia opaca, primer método predeterminado, tope de 10 activos, un único predeterminado por índice parcial y `SELECT ... FOR UPDATE`, borrado lógico, pertenencia validada en el dominio y `Idempotency-Key` por pasajero en el alta | `tests/dominio/tarifas/metodosPago.test.js`; `tests/integracion/tarifas-metodos-pago.test.js`; `tests/seguridad/tarifas-metodos-pago.test.js`; `tests/integracion/tarifas-metodos-pago-pg.test.js` |
| RF-7.3 (parcial) | `registrarTarifaFinal` (puerto interno de M6), `pagarOrden`, `obtenerOrden`, `listarPagosDeUsuario`, `listarOrdenesDeViaje` y sus rutas `POST /tarifas/me/ordenes/{ordenId}/pago` (`pagarOrdenCobro`), `GET /tarifas/ordenes/{ordenId}` (`obtenerOrdenCobro`) y `GET /tarifas/viajes/{viajeId}` (`obtenerTarifaDeViaje`) | Autorización y captura **simuladas** con `PasarelaPagos`: una orden por pagador en `tarifas.ordenes`, autorización/captura deterministas por orden, comisión y neto calculados al capturar, rechazo recuperable que deja la orden `pendiente`, captura condicional `WHERE estado = 'pendiente'` y operaciones en `tarifas.operaciones` dentro de la misma transacción. El pago por HTTP exige al pagador y rol `pasajero`, usa `Idempotency-Key` con alcance por pasajero y orden y mapea rechazo `402 PAGO_RECHAZADO`, captura fallida `502 PAGO_NO_CAPTURADO` y falta de método `409 SIN_METODO_PAGO` | `tests/dominio/tarifas/ordenes.test.js`; `tests/integracion/m6-tarifas.test.js`; `tests/integracion/tarifas-ordenes.test.js`; `tests/seguridad/tarifas-ordenes.test.js`; `tests/integracion/tarifas-ordenes-pg.test.js`; `tests/integracion/tarifas-ordenes-http-pg.test.js` |
| RF-7.4 | `registrarCargoCancelacion` (puerto interno de M6), `calcularCargoCancelacion` y la orden `tipo = cancelacion` | M6 decide si corresponde cargo (ADR 8); M7 aplica base, costo por kilómetro estimado y tope de la versión vigente y registra **una sola orden** por `(viajeId, clienteUsuarioId, 'cancelacion')`, sin conductor. Si el pagador tiene método predeterminado se autoriza y captura; si no, queda `pendiente` con `SIN_METODO_PAGO`. Repetir la llamada devuelve la orden existente y no vuelve a cobrar. La migración 021 amplía el `CHECK` de `tipo` y conserva la unicidad por viaje y tipo | `tests/dominio/tarifas/ordenes.test.js`; `tests/integracion/m6-tarifas.test.js`; `tests/integracion/tarifas-reintegros-pg.test.js` |
| RF-7.5 | `reintegrarOrden` y `POST /admin/tarifas/ordenes/{ordenId}/reintegros` (`reintegrarOrdenCobro`) | Reintegro total o parcial de una orden `capturada` o `reintegrada_parcial`, sólo `operador`/`administrador`. Valida importe positivo y saldo `importeCentavos - reintegradoCentavos`; un exceso responde `409 REINTEGRO_INVALIDO` y un estado no reintegrable `409 ORDEN_NO_REINTEGRABLE`. El adaptador PostgreSQL bloquea la fila con `SELECT ... FOR UPDATE` y revalida estado y saldo; el acumulado pasa a `reintegrada_parcial` o `reintegrada_total`. La operación `reintegro` guarda `referencia = sim-ref-<uuid>` y `datos = { motivo }`; no hay pasarela real. El alta HTTP usa `Idempotency-Key` con alcance `tarifas.reintegro:{actorId}:{ordenId}` y responde `201` | `tests/dominio/tarifas/reintegros.test.js`; `tests/integracion/tarifas-reintegros.test.js`; `tests/seguridad/tarifas-reintegros.test.js`; `tests/integracion/tarifas-reintegros-pg.test.js` |
| RF-7.6 (parcial) | `registrarTarifaFinal`, `pagarOrden`, `pagarOrdenCobro` y sus claves de negocio | Idempotencia de pago: índice único parcial `(viaje_id, usuario_id, tipo)` para no duplicar órdenes, condición `estado = 'pendiente'` para capturar una sola vez y clave `(orden_id, tipo, referencia)` en `tarifas.operaciones` para no duplicar autorizaciones, capturas ni rechazos. La pasarela simulada devuelve referencias deterministas por orden. En HTTP, la `Idempotency-Key` del pago usa el alcance `tarifas.pago:{pasajeroId}:{ordenId}`: un reintento idéntico devuelve `idempotent-replayed: true` sin una segunda captura, un cuerpo distinto responde `409 CLAVE_IDEMPOTENCIA_REUTILIZADA` y un error libera la clave para permitir el reintento | `tests/dominio/tarifas/ordenes.test.js`; `tests/integracion/tarifas-ordenes.test.js`; `tests/integracion/tarifas-ordenes-http-pg.test.js`; `tests/integracion/tarifas-ordenes-pg.test.js` |
| RF-7.7 | `listarPagosDeUsuario`, `obtenerOrden`, `listarOrdenesAdministracion` y sus rutas `GET /tarifas/me/pagos` (`listarPagosPasajero`), `GET /tarifas/ordenes/{ordenId}` (`obtenerOrdenCobro`), `GET /tarifas/viajes/{viajeId}` (`obtenerTarifaDeViaje`) y `GET /admin/tarifas/ordenes` (`listarOrdenesAdministracionTarifas`) | Historial financiero: órdenes por pagador, su estado y las operaciones inmutables de `tarifas.operaciones` (`autorizacion`, `captura`, `rechazo`, `reintegro`), que cubren el alcance enumerado del requisito. El pasajero lista sólo sus órdenes con cursor-desplazamiento y `total`; el detalle devuelve `{ orden, operaciones }` sin `datos` ni `actorUsuarioId`; el personal lista todas las órdenes con filtros por estado, tipo, pagador, viaje y días `desde`/`hasta` inclusivos en UTC. Las liquidaciones al conductor (RF-7.8) se consultan por sus propios endpoints (`GET /tarifas/me/liquidaciones`, `GET /tarifas/liquidaciones/{liquidacionId}` y `GET /admin/tarifas/liquidaciones`) y no se mezclan con `tarifas.operaciones` | `tests/dominio/tarifas/ordenes.test.js`; `tests/dominio/tarifas/administracion.test.js`; `tests/integracion/tarifas-ordenes.test.js`; `tests/seguridad/tarifas-ordenes.test.js`; `tests/integracion/tarifas-admin-ordenes.test.js`; `tests/integracion/tarifas-admin-ordenes-pg.test.js`; `tests/integracion/tarifas-ordenes-http-pg.test.js` |
| RF-7.8 | `crearLiquidacion`, `obtenerLiquidacion`, `listarLiquidacionesDeConductor`, `listarLiquidacionesAdministracion` y `liquidarLiquidacion`; rutas `POST /admin/tarifas/liquidaciones` (`crearLiquidacionConductor`), `GET /tarifas/me/liquidaciones` (`listarLiquidacionesConductor`), `GET /tarifas/liquidaciones/{liquidacionId}` (`obtenerLiquidacionConductor`), `GET /admin/tarifas/liquidaciones` (`listarLiquidacionesAdministracionTarifas`) y `POST /admin/tarifas/liquidaciones/{liquidacionId}/pago` (`pagarLiquidacionConductor`) | Liquidación **simulada** al conductor en `tarifas.liquidaciones` y `tarifas.liquidacion_ordenes`, cubriendo un período inclusivo en UTC de `capturado_en`. Sólo órdenes `tipo = 'viaje'`, `capturada`/`reintegrada_parcial`, del conductor y sin liquidación previa. Por línea: `bruto = importe - reintegrado`, `neto = netoOriginal - round(reintegrado * netoOriginal / importe)` acotado y `comisión = bruto - neto`; los totales suman exactamente el bruto. Clave idempotente `(conductor, desde, hasta)` con `creada: false` sin recálculo, solapamiento `409 PERIODO_SOLAPADO`, sin candidatas `409 SIN_ORDENES_LIQUIDABLES`, monedas mixtas `409 MONEDA_INCONSISTENTE` y revalidación bajo bloqueo `409 LIQUIDACION_DESACTUALIZADA`. Advisory lock por conductor, `SELECT ... FOR UPDATE` de las órdenes en orden de `id` y `UNIQUE (orden_id)`; pago `pendiente` → `liquidada` con `referencia = sim-liq-<id>`, idempotente por estado y por `Idempotency-Key`. Una orden liquidada responde `409 ORDEN_EN_LIQUIDACION` al reintegrarse, tanto en el dominio como dentro de la transacción del adaptador. HTTP: roles `chofer` (propias), `operador` y `administrador` (alta, historial y pago); el alta responde `201` con `creada: true` y `200` con `creada: false` si la clave de negocio ya existía; alcances `tarifas.liquidacion:{actorId}` y `tarifas.liquidacion-pago:{actorId}:{liquidacionId}`; el pago es simulado, sin transferencia ni datos bancarios | `tests/dominio/tarifas/liquidaciones.test.js`; `tests/integracion/tarifas-liquidaciones.test.js`; `tests/seguridad/tarifas-liquidaciones.test.js`; `tests/integracion/tarifas-liquidaciones-pg.test.js`; `tests/integracion/tarifas-liquidaciones-http-pg.test.js` |

**Cobertura completa de M7.** Los cortes 1a/1b/2 implementan RF-7.1 (estimación y parámetros),
el cálculo del importe de RF-7.4, que M6 ya registraba, y RF-7.2 al nivel de medios de pago
simulados. El corte 3a agrega RF-7.3 (autorización y captura simuladas) y RF-7.6 (idempotencia
de negocio) en el dominio y en la persistencia; el corte 3b expone por HTTP las órdenes, el pago,
el detalle con operaciones y el historial del pasajero. El corte 4a agrega el cargo de
cancelación como orden y los reintegros; el corte 4b expone el alta del reintegro y el historial
administrativo de órdenes, con lo que RF-7.4 y RF-7.5 quedan implementados. El corte 5a
implementa RF-7.8 (liquidaciones al conductor) en dominio y persistencia, con pruebas de la
carrera contra PostgreSQL, y el corte 5b lo completa por HTTP: alta con `201`/`200` según
`creada`, detalle, historial administrativo y pago simulado, con `Idempotency-Key` por actor y
por actor+liquidación. RF-7.7 cubre su alcance enumerado (órdenes, autorizaciones, capturas,
rechazos, cargos y reintegros); las liquidaciones se consultan en sus propios endpoints y no
dentro de `tarifas.operaciones`.

| Decisión | Dónde | Por qué |
|---|---|---|
| Dinero en centavos enteros y vista pública decimal | `src/dominio/tarifas/valores.js` | ADR 11, decisión 1 |
| `viaje.base` es el mínimo de la tarifa | `desgloseCalculado` | ADR 11, decisión 2 |
| Una sola versión activa por índice único parcial | `018_tarifas_parametros_cotizaciones.sql` | ADR 11, decisión 3 |
| Cotización con vencimiento y tarifa final con recorrido real | `crearServicioTarifas` | ADR 11, decisión 4 |
| M6 decide el cargo; M7 sólo lo cotiza | `evaluarCargoCancelacion` + `ServicioTarifas` | ADR 8, adenda M7 |
| M7 usa `ServicioMapas` directo, sin M4 | `composicion.js` | ADR 11, decisión 6 |
| Reparto exacto: residuo al último pasajero | `repartirEnCentavos` | ADR 9, adenda M7 |
| Medios de pago simulados con token opaco y referencia persistida | `repositorioMetodosPago*` y `tokenizadorSimulado` | RF-7.2: el token, el PAN y el CVV no se guardan, no se publican y no se registran |
| Un predeterminado activo protegido por índice parcial y `FOR UPDATE` | `019_tarifas_metodos_pago.sql` | Evita dos predeterminados concurrentes y conserva la referencia histórica con borrado lógico |
| Idempotencia con alcance por usuario, no global | `rutas/tarifas.js` y `rutas/adminTarifas.js` | `tarifas.cotizacion:{usuarioId}`, `tarifas.metodo:{usuarioId}` y `tarifas.parametros:{administradorId}` evitan colisiones entre usuarios |
| Una orden por pagador y viaje | `020_tarifas_ordenes_operaciones.sql` | Índices únicos parciales `(viaje_id, usuario_id, tipo)` y `(reserva_id, usuario_id, tipo)` para RF-7.6 |
| Rechazo recuperable, no terminal | `intentarCobro` | La orden sigue `pendiente` con `PAGO_RECHAZADO` y una operación `rechazo`; el pagador reintenta con otro método |
| Captura condicional y operaciones en la misma transacción | `RepositorioOrdenes.actualizar` | `UPDATE ... WHERE estado = 'pendiente'` + inserción idempotente del historial evita doble captura y doble operación |
| Pasarela simulada determinista e idempotente por orden | `pasarelaPagosSimulada` | Sin red ni PAN; referencias `sim-aut-…` y `sim-cap-…` repetibles |
| M6 finaliza aunque M7 falle | `finalizarViaje` | La tarifa final es best-effort; la orden se reconcilia con `registrarTarifaFinal` o `pagarOrden` |
| Cargo de cancelación como orden sin conductor | `registrarCargoCancelacion` | RF-7.4: una orden por viaje y pagador, idempotente por `(viajeId, usuarioId, 'cancelacion')`; no genera liquidación |
| Reintegro con referencia propia y sin pasarela real | `reintegrarOrden` | RF-7.5: `sim-ref-<uuid>` es un evento contable; no hay red ni devolución bancaria |
| Saldo reintegrable bajo `SELECT ... FOR UPDATE` | `RepositorioOrdenes.reintegrar` | Dos reintegros concurrentes con claves distintas no pueden superar lo capturado |
| Historial administrativo con dos consultas SQL | `RepositorioOrdenes.listarAdministracion` | Página y `count(*)` separados, sin `OVER ()`; filtros parametrizados e índices de 020/021 |
| Liquidación con bruto, comisión y neto por orden | `lineaLiquidacion` + `netoLiquidadoCentavos` | RF-7.8: el reintegro reduce el bruto y el neto en forma proporcional; `comisión + neto = bruto` en cada línea y en el total |
| Una liquidación por conductor y período, una orden en una sola liquidación | `022_tarifas_liquidaciones.sql` | Índice único `(conductor_usuario_id, desde, hasta)` y `UNIQUE (orden_id)` en `liquidacion_ordenes` |
| Advisory lock por conductor + `FOR UPDATE` de órdenes en orden de id | `RepositorioLiquidaciones.crearSiFalta` | Evita altas y solapamientos concurrentes; si una orden cambió desde el cálculo responde `LIQUIDACION_DESACTUALIZADA` en vez de liquidar un importe viejo |
| Una orden liquidada no se reintegra | `reintegrarOrden` + `RepositorioOrdenes.reintegrar` | `ORDEN_EN_LIQUIDACION` en el dominio y otra vez después del `FOR UPDATE`, para no dejar asientos cruzados |
| Pago de liquidación simulado e idempotente | `marcarLiquidada` | `UPDATE ... WHERE estado = 'pendiente'` con `referencia = sim-liq-<id>`; no hay transferencia real |
| Alta de liquidación con `201`/`200` según la clave de negocio | `POST /admin/tarifas/liquidaciones` | RF-7.8: `creada: true` responde `201`; una clave `(conductor, desde, hasta)` existente responde `200` con `creada: false` y no recalcula |
| Idempotencia de liquidaciones por actor y por actor+liquidación | `rutas/adminTarifas.js` | `tarifas.liquidacion:{actorId}` y `tarifas.liquidacion-pago:{actorId}:{liquidacionId}` evitan colisiones entre operadores |

## M8 — Notificaciones, documentos y soporte (ADR 12 y ADR 13)

M8 es un consumidor de eventos, no un orquestador: procesa los eventos durables del outbox
(ADR 12) y pide datos a los módulos dueños por los puertos `ServicioViajesConsulta`,
`ServicioQrViajes`, `ServicioTarifasConsulta` y `ServicioContactos`. Los estados viven como
datos en `src/dominio/notificaciones/modelos.js`. Evidencia del incremento: `src/dominio/notificaciones/`,
migraciones 023 (outbox), 024 (`viajes.qr_tokens`) y 025 (`notificaciones`), `tests/dominio/notificaciones/`,
`tests/integracion/notificaciones-http.test.js`, `tests/seguridad/notificaciones.test.js`,
`tests/integracion/cache-ttl-redis.test.js`, `tests/integracion/bus-eventos-redis.test.js`,
`tests/integracion/mensajeria-rabbit.test.js`, `tests/integracion/consumidor-rabbit.test.js` y
`tests/integracion/outbox-pg.test.js`.

| Requisito | Operación OpenAPI | Regla / caso de uso | Pruebas |
|---|---|---|---|
| RF-8.1 | `procesarEvento` (consumidor del outbox); `GET /notificaciones`, `GET /notificaciones/{id}` | Hitos de viaje desde los eventos `viajes.*` (`VIAJE_CREADO`, `CONDUCTOR_ARRIBO`, `VIAJE_INICIADO`, `VIAJE_FINALIZADO`, `VIAJE_CANCELADO`) y asignación desde `despacho.solicitud_asignada` (`CONDUCTOR_ASIGNADO`), por el canal preferido del cliente con default `email` | `tests/dominio/notificaciones/consumidor.test.js`; `tests/integracion/notificaciones-http.test.js`; `tests/seguridad/notificaciones.test.js` |
| RF-8.2 | `procesarEvento`; activación desde reserva `POST /despacho/solicitudes/desde-reserva` (M5) | Mecanismo de notificación por eventos ya implementado; los hitos propios de reserva (creación, confirmación, recordatorio) se emitirán cuando M9 los genere y el consumidor ya los admite por el evento de asignación | `tests/dominio/notificaciones/consumidor.test.js` |
| RF-8.3 | `POST /documentos/qr/viajes/{viajeId}` | `emitirQr`: token opaco de un solo uso emitido por M6 (`ServicioQrViajes.emitirTokenQr`), sólo su hash en `viajes.qr_tokens`, TTL `VIAJES_QR_TTL_MS` y único vigente por índice parcial; el token nunca se persiste en M8 ni se registra | `tests/dominio/notificaciones/servicio.test.js`; `tests/integracion/notificaciones-http.test.js`; `tests/seguridad/notificaciones.test.js` |
| RF-8.4 | `procesarEvento` (comprobante tras finalización o captura); `POST /documentos/comprobantes/viajes/{viajeId}`, `GET /documentos/comprobantes/{id}` | `GeneradorComprobante` (PDF determinista detrás de puerto, `pdf-lib`): un PDF por `(referencia, usuario, tipo)` con hash SHA-256 verificable; sin código de inicio ni datos de terceros | `tests/dominio/notificaciones/servicio.test.js`; `tests/integracion/notificaciones-http.test.js` |
| RF-8.5 | `POST /documentos/comprobantes/viajes/{viajeId}` (regenera o devuelve el existente); `POST /notificaciones/{id}/reenviar` | `generarComprobanteViaje` no duplica el PDF; `reenviarNotificacion` crea un intento nuevo sólo sobre una notificación `fallida`, con `Idempotency-Key` | `tests/integracion/notificaciones-http.test.js`; `tests/seguridad/notificaciones.test.js` |
| RF-8.6 | `GET /notificaciones/{id}/intentos`; trabajo periódico `reintentosNotificaciones` | `listarIntentos` (seguimiento de entregas, número atómico por repositorio) y reintento automático con backoff hasta `NOTIFICACIONES_REINTENTOS_MAXIMOS`; agotado, la notificación queda `fallida` con su historial | `tests/dominio/notificaciones/servicio.test.js`; `tests/integracion/notificaciones-http.test.js` |
| RF-8.7 | `POST`/`GET /tickets`, `GET /tickets/{id}`, `POST /tickets/{id}/estado` | `abrirTicket` (sólo participante si referencia un viaje), `cambiarEstadoTicket` con `TRANSICIONES_TICKET` y `UPDATE` condicional, historial append-only en `historial_tickets` | `tests/dominio/notificaciones/servicio.test.js`; `tests/integracion/notificaciones-http.test.js`; `tests/seguridad/notificaciones.test.js` |
| RF-8.8 | Consumidor RabbitMQ (`MENSAJERIA_ADAPTADOR=rabbitmq`) | Cola durable `taxii.m8.notificaciones` con ack sólo tras persistir el efecto, `nack` con reintento (5 fallos → DLQ) y deduplicación por `eventoId`; en memoria el relay entrega en proceso con la misma interfaz | `tests/integracion/mensajeria-rabbit.test.js`; `tests/integracion/consumidor-rabbit.test.js`; `tests/integracion/outbox-pg.test.js` |

### Infraestructura del incremento (RNF-10, RNF-11 y T-022)

| Requisito | Operación / componente | Regla / caso de uso | Pruebas |
|---|---|---|---|
| RNF-10 | Exchange `topic` durable `taxii.eventos`, routing key `{modulo}.{tipo}`; tablas `despacho`/`viajes`/`tarifas.outbox_eventos` (migración 023) | Mensajería asíncrona con outbox transaccional: la fila se inserta en la misma transacción que el hecho de negocio y un relay por módulo publica después del commit con `FOR UPDATE SKIP LOCKED` y backoff acotado | `tests/integracion/mensajeria-rabbit.test.js`; `tests/integracion/outbox-pg.test.js` |
| RNF-11 | `CACHE_ADAPTADOR=redis`; claves `ubicacion:vigente:{id}` y `ubicacion:celda:{geohash}`; canal pub/sub `taxii:viaje:{id}` | Redis administra el estado efímero con TTL e invalidación: `EXPIRE` igual a `UBICACION_TTL_MS`, actualización atómica last-write-wins por script Lua y fanout del SSE por pub/sub con conexión de comandos y conexión suscriptora separadas | `tests/integracion/cache-ttl-redis.test.js`; `tests/integracion/bus-eventos-redis.test.js` |
| T-022 | Selectores `CACHE_ADAPTADOR` y `MENSAJERIA_ADAPTADOR`; perfil Compose `integraciones` y trabajo de CI `integraciones` | Adaptadores reales sólo con `PERSISTENCIA=postgres`; los defaults `memoria` mantienen `npm run dev:memoria` sin brokers. `/ready` verifica Redis y RabbitMQ con timeout corto; `/health` sigue sin dependencias | `tests/integracion/cache-ttl-redis.test.js`; `tests/integracion/mensajeria-rabbit.test.js`; `tests/observabilidad/salud.test.js` |

### Decisiones de diseño asociadas

| Decisión | Dónde | Por qué |
|---|---|---|
| M8 consume eventos, no consulta tablas ajenas | `src/dominio/notificaciones/servicio.js` | ADR 13, decisión 1 |
| El QR envuelve un token opaco de M6, no el código | `viajes.qr_tokens` + `ServicioQrViajes` | ADR 13, decisión 2 |
| Reintentos con seguimiento y backoff acotado | `reintentos.js` + `intentos_notificacion` | ADR 13, decisión 3 |
| Comprobantes PDF y tickets con historial | `comprobantes` + `tickets`/`historial_tickets` | ADR 13, decisión 4 |
| Estados como datos (`TRANSICIONES_TICKET`) | `src/dominio/notificaciones/modelos.js` | ADR 13, decisión 5 |
| Outbox transaccional y relay por módulo | `src/infra/mensajeria/` + migración 023 | ADR 12, decisión 2 |
| Deduplicación por `eventoId` antes de todo efecto | `eventos_procesados` + claves de negocio | ADR 12, decisión 2 |

## Límite de evidencia

- Las pruebas en memoria y HTTP no sustituyen a las pruebas PostgreSQL. Estas últimas
  requieren `DATABASE_URL` y quedan en `tests/integracion/*-pg.test.js`; sin esa variable
  se omiten con `t.skip` en lugar de fallar.
- **Cerrado:** la carrera Q-1 de M5 ya está demostrada contra PostgreSQL real en
  `tests/integracion/despacho-pg.test.js`, sobre el `SELECT ... FOR UPDATE` del ADR 4 y no
  sólo sobre los adaptadores en memoria. Verifica además el estado final en la base: una
  sola oferta aceptada, un conductor ocupado y 49 de vuelta a `disponible`.
- Con adaptadores en memoria la carrera Q-2 se resuelve siempre a favor de la cancelación,
  porque el camino de aceptación atraviesa más puntos de espera. Los invariantes se verifican
  igual, los dos órdenes posibles se cubren con pruebas deterministas, y la variante
  PostgreSQL ejercita el entrelazado real.
- **Cerradas:** la carrera del **último asiento compartido** (Q-4) y el ingreso con el
  vehículo en camino (Q-5) se prueban en `tests/integracion/viajes-compartidos.test.js` y
  contra PostgreSQL real en `tests/integracion/viajes-pg.test.js`. El bloqueo de la fila del
  viaje y el índice único parcial de acompañantes activos son las dos defensas de Q-4.
- **Riesgo residual de la variante C:** el precio se calcula antes del bloqueo que cuenta los
  acompañantes, por lo que dos incorporaciones simultáneas pueden mantener el reparto de su
  cotización aunque cambie el conteo final. Además, los índices únicos de viaje activo no cruzan
  `viajes.viajes` y `viajes.pasajeros`; el detalle y las opciones de cierre están en el ADR 9,
  decisión 7.
- El importe del **cargo de cancelación lo calcula M7** (`origen: 'tarifas'`) con la versión
  vigente de `tarifas.parametros` y el tope configurado. Desde el corte 3a existen
  **órdenes de cobro con autorización y captura simuladas** en `tarifas.ordenes` y
  `tarifas.operaciones`; el corte 3b las expone por HTTP (`GET /tarifas/viajes/{viajeId}`,
  `GET /tarifas/ordenes/{ordenId}`, `GET /tarifas/me/pagos` y
  `POST /tarifas/me/ordenes/{ordenId}/pago`). El corte 4a agrega el cargo de cancelación como
  orden `tipo = cancelacion` y los reintegros totales o parciales; el corte 4b expone
  `POST /admin/tarifas/ordenes/{ordenId}/reintegros` y el historial administrativo
  `GET /admin/tarifas/ordenes`. El corte 5a agrega las **liquidaciones al conductor** en
  `tarifas.liquidaciones` y `tarifas.liquidacion_ordenes`, con el pago simulado y la guarda de
  `ORDEN_EN_LIQUIDACION`. El corte 5b las expone por HTTP
  (`GET /tarifas/me/liquidaciones`, `GET /tarifas/liquidaciones/{liquidacionId}`,
  `GET`/`POST /admin/tarifas/liquidaciones` y
  `POST /admin/tarifas/liquidaciones/{liquidacionId}/pago`), con `201`/`200` según `creada` y
  alcances de idempotencia por actor y por actor+liquidación. **RF-7.1 a RF-7.8 quedan
  implementados**; RF-7.7 cubre órdenes y operaciones (incluido `reintegro`), y las
  liquidaciones de RF-7.8 se consultan en sus propios endpoints, no dentro de
  `tarifas.operaciones`.
- El **bus de eventos del SSE** es en proceso por omisión (`CACHE_ADAPTADOR=memoria`); con
  `CACHE_ADAPTADOR=redis` el fanout viaja por pub/sub en un canal por viaje
  (`taxii:viaje:{id}:eventos`), de modo que una instancia que publica retransmite a todas las
  suscritas (ADR 12, decisión 1). En ambos modos la recuperación por `Last-Event-ID` lee el
  historial desde la base y no depende del bus.
- Riesgo residual del ADR 8: si el proceso cae entre la cancelación del viaje y la reapertura
  de la solicitud, queda una solicitud asignada a un conductor liberado hasta que la tarea de
  vencimientos de M5 la cierre.
- La **tarea pesada** (500 choferes, una posición cada 2 segundos) está medida en
  `docs/mediciones.md` con la versión ingenua y la versión con lotes (ADR 5); la adopción de
  Redis para la vigencia (ADR 12) obliga a remedirla y comparar la variante Redis contra las
  dos anteriores.
- Los módulos emisores publican **eventos durables por RabbitMQ** a través del outbox
  transaccional (migración 023, relay con `FOR UPDATE SKIP LOCKED`) y M8 los consume desde
  `taxii.m8.notificaciones` con deduplicación por `eventoId`; los adaptadores reales se
  verifican en el trabajo de CI `integraciones` (ADR 12).

## Familia de identificadores

- `RF-x.y` y `RNF-xx`: enunciado nuevo (`docs/requisitos2.md`).
- `VC-x`: variante C de viajes compartidos.
- `Q-x`: exigencias numéricas y de proceso del enunciado original (`docs/requisitos1.pdf`).
