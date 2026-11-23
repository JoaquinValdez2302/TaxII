/**
 * M7 es propietario del esquema `tarifas` (parámetros versionados, cotizaciones, medios de
 * pago, órdenes de cobro y operaciones). Ningún otro módulo escribe ni consulta ese esquema:
 * M6 consume el puerto `ServicioTarifas` que se declara acá y es el contrato canónico.
 *
 * Dependencias de M7:
 * - `ServicioMapas` (M4), **directamente**, para estimar distancia y duración. Se usa el
 *   puerto compartido y no el servicio de ubicación para no agregar la arista
 *   M3 → M6 → M7 → M4 → M3 al ciclo que ya se rompe en composición (ADR 6 y ADR 8).
 * - `Reloj` para la vigencia de las cotizaciones y las marcas de las operaciones.
 * - `RepositorioOrdenes` y `PasarelaPagos` para el cobro simulado de los cortes 3a en
 *   adelante. La pasarela no tiene red: es determinista e idempotente por orden.
 *
 * Los reintegros (RF-7.5) y el cargo de cancelación como orden (RF-7.4) se agregaron en el
 * corte 4a; el corte 4b expone el alta del reintegro y el historial administrativo de órdenes
 * por HTTP. Las liquidaciones al conductor (RF-7.8) se agregan en el corte 5a a nivel de
 * dominio y persistencia; sus endpoints HTTP son del corte 5b.
 *
 * @typedef {Object} RepositorioTarifas
 * @property {() => Promise<import('./modelos.js').ParametrosTarifa|null>} obtenerVigentes
 *   Devuelve la única versión activa (`vigenteHasta === null`) o `null` si no hay ninguna.
 * @property {(parametros: import('./modelos.js').ParametrosTarifa) => Promise<import('./modelos.js').ParametrosTarifa>} crearParametros
 *   Cierra la versión activa en la misma transacción y guarda la nueva. Dos reemplazos
 *   simultáneos no pueden dejar dos versiones activas: el índice único parcial y el
 *   `FOR UPDATE` del adaptador PostgreSQL lo impiden.
 * @property {(cotizacion: import('./modelos.js').Cotizacion) => Promise<import('./modelos.js').Cotizacion>} guardarCotizacion
 * @property {(id: string) => Promise<import('./modelos.js').Cotizacion|null>} buscarCotizacion
 *
 * @typedef {Object} RepositorioMetodosPago
 * @property {(metodo: import('./modelos.js').MetodoPago) => Promise<import('./modelos.js').MetodoPago>} crear
 *   Si es el primer método activo del usuario, lo guarda como predeterminado. Si ya hay
 *   `MAXIMO_METODOS_PAGO` activos, lanza `LIMITE_METODOS_ALCANZADO` (409). El adaptador
 *   PostgreSQL serializa las altas del mismo usuario para que dos concurrentes no violen el
 *   tope ni creen dos predeterminados.
 * @property {(usuarioId: string) => Promise<Array<import('./modelos.js').MetodoPago>>} listarActivosPorUsuario
 *   Sólo `estado = 'activo'`, orden `creadoEn DESC, id DESC`.
 * @property {(id: string) => Promise<import('./modelos.js').MetodoPago|null>} buscarPorId
 *   Devuelve también los eliminados, para que el caso de uso decida el 404 sin revelar filas
 *   ajenas.
 * @property {(metodo: import('./modelos.js').MetodoPago) => Promise<import('./modelos.js').MetodoPago|null>} actualizar
 *   Actualiza alias y `predeterminado` de una fila activa del mismo usuario. Para marcar un
 *   método como predeterminado se usa `marcarPredeterminado`, que además desmarca el previo.
 * @property {(datos: {usuarioId: string, metodoId: string, ahora: Date}) => Promise<import('./modelos.js').MetodoPago|null>} marcarPredeterminado
 *   En una transacción bloquea los métodos activos del usuario con `SELECT ... FOR UPDATE`,
 *   desmarca el predeterminado anterior y marca el nuevo. Devuelve `null` si el método no
 *   existe, no es del usuario o está eliminado.
 * @property {(datos: {id: string, ahora: Date}) => Promise<boolean>} eliminar
 *   Borrado lógico: `estado = 'eliminado'` y `predeterminado = false`. Devuelve `false` si la
 *   fila no existe o ya estaba eliminada.
 *
 * @typedef {Object} RepositorioOrdenes
 * @property {(orden: import('./modelos.js').OrdenCobro) => Promise<import('./modelos.js').OrdenCobro>} crearSiFalta
 *   Idempotente por las claves de negocio `(viaje_id, usuario_id, tipo)` y
 *   `(reserva_id, usuario_id, tipo)`. Ante una violación del índice único devuelve la orden
 *   existente, no un error. La orden se crea en `pendiente`.
 * @property {(datos: {viajeId: string, usuarioId: string, tipo: string}) => Promise<import('./modelos.js').OrdenCobro|null>} buscarPorViajeYUsuario
 * @property {(datos: {viajeId: string}) => Promise<Array<import('./modelos.js').OrdenCobro>>} listarPorViaje
 *   Todas las órdenes del viaje, en orden de creación ascendente.
 * @property {(datos: {usuarioId: string, limite: number, desplazamiento: number}) => Promise<{ordenes: Array<import('./modelos.js').OrdenCobro>, total: number}>} listarPorUsuario
 *   Sólo las órdenes del usuario, orden `creadoEn DESC, id DESC`; `total` cuenta todas las
 *   filas, no sólo la página.
 * @property {(datos: {estado: string|null, tipo: string|null, usuarioId: string|null, viajeId: string|null, desde: string|null, hasta: string|null, limite: number, desplazamiento: number}) => Promise<{ordenes: Array<import('./modelos.js').OrdenCobro>, total: number}>} listarAdministracion
 *   RF-7.7. Historial administrativo de todas las órdenes con filtros opcionales por estado,
 *   tipo, pagador, viaje y ventana de días `AAAA-MM-DD` inclusiva en UTC (`desde` compara
 *   contra el inicio del día y `hasta` contra el inicio del día siguiente). Orden
 *   `creadoEn DESC, id DESC`; `total` cuenta todas las coincidencias, no sólo la página.
 *   PostgreSQL usa dos consultas parametrizadas (página y `count(*)`) y memoria reproduce la
 *   misma semántica con comparaciones de `Date` y desempate estable por `id`.
 * @property {(id: string) => Promise<import('./modelos.js').OrdenCobro|null>} buscar
 * @property {(datos: {ordenId: string, importeCentavos: number, motivo: string, actorUsuarioId: string, referencia: string, ahora: Date}) => Promise<{orden: import('./modelos.js').OrdenCobro, operacion: import('./modelos.js').OperacionPago}|null>} reintegrar
 *   RF-7.5. Reintegro total o parcial en una sola sección crítica: bloquea la orden con
 *   `SELECT ... FOR UPDATE` (PostgreSQL) o verifica y escribe sin `await` (memoria), revalida
 *   que el estado sea reintegrable y que `importeCentavos` no supere
 *   `importeCentavos - reintegradoCentavos`, inserta la operación `reintegro` con
 *   `referencia` y `datos = { motivo }`, y actualiza `reintegradoCentavos`, el estado
 *   (`reintegrada_parcial` o `reintegrada_total`) y `actualizadoEn`. Devuelve `null` sin
 *   escribir cuando la orden no existe, su estado no admite reintegro o el importe excede el
 *   saldo. La unicidad de `(orden_id, tipo, referencia)` evita duplicar el evento.
 * @property {(orden: import('./modelos.js').OrdenCobro, opciones?: {desdeEstado?: string|null, operaciones?: Array<import('./modelos.js').OperacionPago>}) => Promise<import('./modelos.js').OrdenCobro|null>} actualizar
 *   Actualización condicional por `id` y, si se indica `desdeEstado`, por el estado actual
 *   (`UPDATE ... WHERE estado = $n`). Devuelve `null` si la fila cambió de estado. Las
 *   operaciones se insertan en la misma transacción que la actualización; repetir una
 *   operación con la misma `(orden_id, tipo, referencia)` no la duplica.
 * @property {(operacion: import('./modelos.js').OperacionPago) => Promise<import('./modelos.js').OperacionPago>} registrarOperacion
 *   Inserta un evento inmutable del historial; si ya existe la misma
 *   `(orden_id, tipo, referencia)`, devuelve el existente.
 * @property {(ordenId: string) => Promise<Array<import('./modelos.js').OperacionPago>>} listarOperaciones
 *   Orden `ocurridoEn ASC, id ASC`.
 *
 * @typedef {Object} RepositorioLiquidaciones
 * @property {(datos: {conductorUsuarioId: string, desde: string, hasta: string}) => Promise<Array<import('./modelos.js').OrdenCobro>>} listarLiquidables
 *   RF-7.8. Órdenes candidatas de una liquidación: `tipo = 'viaje'`,
 *   `conductorUsuarioId` del conductor, estado `capturada` o `reintegrada_parcial`,
 *   `capturadoEn` dentro de `desde`..`hasta` inclusivo en UTC y que todavía no pertenecen a
 *   ninguna liquidación. Orden `capturadoEn ASC, id ASC`. Una orden `cancelacion` (sin
 *   conductor) nunca es candidata.
 * @property {(datos: {liquidacion: import('./modelos.js').Liquidacion, lineas: Array<import('./modelos.js').LineaLiquidacion>}) => Promise<{liquidacion: import('./modelos.js').Liquidacion, lineas: Array<import('./modelos.js').LineaLiquidacion>, creada: boolean}>} crearSiFalta
 *   Alta idempotente por la clave de negocio `(conductorUsuarioId, desde, hasta)`. Si la clave
 *   ya existe devuelve esa liquidación y sus líneas con `creada: false`, sin recalcular. Un
 *   período que se solape con otro del mismo conductor lanza `PERIODO_SOLAPADO` (409).
 *   PostgreSQL toma un advisory lock por conductor, bloquea cada orden candidata con
 *   `SELECT ... FOR UPDATE` en orden de `id` y revalida estado, conductor, ventana de captura,
 *   `reintegradoCentavos` y que la orden no esté ya incluida; si algo cambió lanza
 *   `LIQUIDACION_DESACTUALIZADA` (409) y el operador debe reintentar. El adaptador en memoria
 *   reproduce la semántica con una sección crítica sin `await`, pero la garantía real es la
 *   del motor.
 * @property {(id: string) => Promise<import('./modelos.js').Liquidacion|null>} buscar
 * @property {(datos: {conductorUsuarioId: string, desde: string, hasta: string}) => Promise<import('./modelos.js').Liquidacion|null>} buscarPorClave
 *   Liquidación de la clave de negocio exacta, o `null`.
 * @property {(ordenId: string) => Promise<import('./modelos.js').Liquidacion|null>} buscarLiquidacionDeOrden
 *   Liquidación a la que pertenece una orden, o `null`. Es la lectura que usa el dominio para
 *   responder `ORDEN_EN_LIQUIDACION` antes de reintegrar; el adaptador de órdenes repite la
 *   comprobación dentro de su transacción.
 * @property {(liquidacionId: string) => Promise<Array<import('./modelos.js').LineaLiquidacion>>} listarLineas
 *   Líneas en orden de `capturadoEn ASC, id ASC`.
 * @property {(datos: {conductorUsuarioId: string, limite: number, desplazamiento: number}) => Promise<{liquidaciones: Array<import('./modelos.js').Liquidacion>, total: number}>} listarPorConductor
 *   Liquidaciones del conductor, orden `desde DESC, creadoEn DESC, id DESC`; `total` cuenta
 *   todas las filas, no sólo la página.
 * @property {(datos: {conductorUsuarioId: string|null, estado: string|null, desde: string|null, hasta: string|null, limite: number, desplazamiento: number}) => Promise<{liquidaciones: Array<import('./modelos.js').Liquidacion>, total: number}>} listarAdministracion
 *   Historial administrativo. Filtros opcionales por conductor, estado y ventana de días
 *   `AAAA-MM-DD` inclusiva en UTC sobre `creadoEn` (no sobre el período liquidado). Mismo
 *   orden y total que `listarPorConductor`; PostgreSQL usa dos consultas parametrizadas
 *   (página y `count(*)::integer`).
 * @property {(datos: {liquidacionId: string, referencia: string, actorUsuarioId: string, ahora: Date}) => Promise<import('./modelos.js').Liquidacion|null>} marcarLiquidada
 *   Pago simulado: `UPDATE ... WHERE id = $1 AND estado = 'pendiente'` que escribe
 *   `estado = 'liquidada'`, `referencia`, `liquidadaEn`, `liquidadaPor` y `actualizadoEn`.
 *   Devuelve la fila vigente. Si ya estaba `liquidada`, la devuelve sin cambios (idempotente);
 *   si la liquidación no existe, `null`. No hay transferencia real.
 *
 * @typedef {Object} PasarelaPagos
 * @property {(datos: {orden: object, metodo: object}) => Promise<{estado: string, referencia?: string, motivo?: string}>} autorizar
 *   Determinista por orden. La referencia del método `sim-rechazo-0000` produce
 *   `{ estado: 'rechazada', motivo: 'FONDOS_INSUFICIENTES' }`; cualquier otra produce
 *   `{ estado: 'autorizada', referencia: 'sim-aut-<ordenId>' }`. No hay red ni PAN.
 * @property {(datos: {orden: object, autorizacion: object}) => Promise<{estado: string, referencia?: string, motivo?: string}>} capturar
 *   Captura una autorización aprobada con referencia determinista `sim-cap-<ordenId>`. Un
 *   reintento de la misma orden devuelve la misma referencia (RF-7.6).
 *
 * @typedef {Object} TokenizadorPagos
 * @property {(datos: {token: string}) => Promise<{marca: string, ultimos4: string, referencia: string}>} tokenizar
 *   El adaptador simulado mapea tokens opacos a una referencia no sensible. Un token
 *   desconocido lanza `METODO_PAGO_INVALIDO` (400). El token original nunca se persiste, se
 *   registra en logs ni se devuelve por HTTP.
 *
 * @typedef {Object} ServicioTarifas
 * @property {() => Promise<{parametros: object}>} obtenerParametros
 *   Versión vigente. Si no existe, `503 TARIFA_NO_DISPONIBLE`.
 * @property {(datos: {actor: {id: string, rol: string}, datos: object}) => Promise<{parametros: object}>} reemplazarParametros
 *   Sólo administrador (`403 ROL_INSUFICIENTE`). Valida los importes, cierra la versión
 *   vigente e inserta la siguiente. Los importes de entrada y de salida están en unidades
 *   monetarias con dos decimales; la persistencia es en centavos.
 * @property {(datos: {usuarioId: string, datos: object}) => Promise<{cotizacion: object}>} calcularCotizacion
 *   Estima la ruta con `ServicioMapas`, aplica la versión vigente y persiste la cotización
 *   con vencimiento. No crea una orden de pago.
 * @property {(datos: {actor: {id: string, rol: string}, datos: object}) => Promise<{cotizacion: object}>} cotizarViaje
 *   Igual que `calcularCotizacion`, pero exige rol `pasajero` y toma el dueño del actor.
 * @property {(datos: {actor: {id: string, rol: string}, cotizacionId: string}) => Promise<{cotizacion: object}>} obtenerCotizacion
 *   Sólo el dueño. Una cotización ajena responde `403 COTIZACION_AJENA`; una inexistente,
 *   `404 COTIZACION_NO_ENCONTRADA`. La vista incluye `expirada` calculado con el reloj.
 * @property {(datos: {viaje: object, pasajeros: Array<string|object>}) => Promise<{importe: number, moneda: string, origen: string, reglaReparto: string, parametrosId: string, versionParametros: number, desglose: object, partes: Array<{usuarioId: string, importeCentavos: number}>}>} calcularTarifaFinal
 *   Calcula con `viaje.recorrido` y reparte en centavos: la suma de `partes` es exactamente
 *   el total. No persiste: el registro del cobro pertenece a un corte posterior.
 * @property {(datos: {viaje: object, motivo: string}) => Promise<{importe: number, moneda: string, origen: string, detalle: object}>} calcularCargoCancelacion
 *   M6 decide si corresponde cargo (ADR 8); M7 sólo pone el precio con la versión vigente y
 *   el tope configurado. `origen` vale `tarifas`. Es cálculo puro y no persiste nada.
 * @property {(datos: {viaje: object, motivo: string}) => Promise<{importe: number, moneda: string, origen: string, ordenId: string, estado: string, detalle: object}>} registrarCargoCancelacion
 *   RF-7.4. Calcula el mismo importe que `calcularCargoCancelacion` y registra una orden
 *   `cancelacion` idempotente por `(viajeId, clienteUsuarioId, tipo)`, sin conductor. Si el
 *   pagador tiene método predeterminado activo, autoriza y captura; si no, queda `pendiente`
 *   con `SIN_METODO_PAGO`, y un rechazo la deja `pendiente` con `PAGO_RECHAZADO`. Repetir la
 *   llamada devuelve la orden existente sin cobrar dos veces. Sólo lanza por infraestructura
 *   o parámetros (`503 TARIFA_NO_DISPONIBLE`); M6 lo absorbe para no impedir la cancelación.
 * @property {(datos: {actor: {id: string, rol: string}, ordenId: string, importe: number, motivo: string}) => Promise<{orden: object, operacion: object}>} reintegrarOrden
 *   RF-7.5. Sólo `operador` o `administrador` (`403 ROL_INSUFICIENTE`). Una orden inexistente
 *   responde `404 ORDEN_NO_ENCONTRADA`; un estado que no admite reintegro (pendiente,
 *   autorizada, cancelada o ya reintegrada por completo), `409 ORDEN_NO_REINTEGRABLE`; un
 *   importe mayor al saldo reintegrable, `409 REINTEGRO_INVALIDO`. `importe` es un decimal
 *   positivo y `motivo` de 5 a 300 caracteres. La referencia `sim-ref-<uuid>` la genera el
 *   dominio: la pasarela simulada no hace un reintegro real. Una orden que ya pertenece a una
 *   liquidación responde `409 ORDEN_EN_LIQUIDACION`, y el adaptador de órdenes vuelve a
 *   comprobarlo dentro de la transacción del reintegro.
 * @property {(datos: {actor: {id: string, rol: string}, conductorUsuarioId: string, desde: string, hasta: string}) => Promise<{liquidacion: object, lineas: Array<object>, creada: boolean}>} crearLiquidacion
 *   RF-7.8 (corte 5a). Sólo `operador` o `administrador`. Valida el UUID del conductor y el
 *   período `AAAA-MM-DD` inclusivo en UTC (`400 PERIODO_INVALIDO`); un período de más de 366
 *   días también se rechaza. Toma las órdenes `viaje` capturadas o parcialmente reintegradas
 *   del conductor, no liquidadas, con `capturadoEn` en el período. Sin candidatos,
 *   `409 SIN_ORDENES_LIQUIDABLES`; monedas distintas, `409 MONEDA_INCONSISTENTE`; período
 *   solapado, `409 PERIODO_SOLAPADO`; órdenes que cambiaron entre el cálculo y la escritura,
 *   `409 LIQUIDACION_DESACTUALIZADA`. Es idempotente por `(conductor, desde, hasta)`:
 *   repetirla devuelve `creada: false` sin recalcular. `lineas` y `liquidacion` salen en su
 *   vista pública.
 * @property {(datos: {actor: {id: string, rol: string}, liquidacionId: string}) => Promise<{liquidacion: object, ordenes: Array<object>}>} obtenerLiquidacion
 *   Conductor dueño o personal de operación. Una liquidación ajena responde
 *   `403 LIQUIDACION_AJENA`; una inexistente, `404 LIQUIDACION_NO_ENCONTRADA`. `ordenes` son
 *   las líneas públicas de la liquidación.
 * @property {(datos: {actor: {id: string, rol: string}, limite?: number, cursor?: string}) => Promise<{liquidaciones: Array<object>, siguienteCursor: string|null, total: number}>} listarLiquidacionesDeConductor
 *   Sólo rol `chofer` (`403 ROL_INSUFICIENTE`). Sus propias liquidaciones, orden
 *   `desde DESC, creadoEn DESC, id DESC`, cursor-desplazamiento y total.
 * @property {(datos: {actor: {id: string, rol: string}, conductorUsuarioId?: string|null, estado?: string|null, desde?: string|null, hasta?: string|null, limite?: number, cursor?: string}) => Promise<{liquidaciones: Array<object>, siguienteCursor: string|null, total: number}>} listarLiquidacionesAdministracion
 *   Sólo `operador` o `administrador`. Filtros opcionales por conductor, estado y días
 *   `AAAA-MM-DD` inclusivos en UTC sobre `creadoEn`; mismo orden, cursor y total.
 * @property {(datos: {actor: {id: string, rol: string}, liquidacionId: string}) => Promise<{liquidacion: object}>} liquidarLiquidacion
 *   Sólo `operador` o `administrador`. Pago **simulado**: `pendiente` → `liquidada` con
 *   `referencia = sim-liq-<liquidacionId>`, `liquidadaEn` y `liquidadaPor`. Pagar una
 *   liquidación ya liquidada devuelve la misma fila sin cambios; una inexistente, `404
 *   LIQUIDACION_NO_ENCONTRADA`.
 * @property {(datos: {ruta: {distanciaMetros: number, duracionSegundos: number}, cantidadPasajeros: number}) => Promise<{importe: number, moneda: string, origen: string, reglaReparto: string, detalle: object}>} estimarViajeCompartido
 *   Estimación por pasajero de la variante C. La cotización muestra un importe redondeado al
 *   centavo; `calcularTarifaFinal` es la que garantiza el reparto exacto (ADR 9, adenda M7).
 * @property {(datos: {actor: {id: string, rol: string}, datos: {token: string, alias?: string}}) => Promise<{metodo: object}>} registrarMetodoPago
 *   RF-7.2. Sólo `pasajero`. Tokeniza el token simulado, guarda la referencia y marca el
 *   primer método activo como predeterminado. Tope `LIMITE_METODOS_ALCANZADO` (409).
 * @property {(datos: {actor: {id: string, rol: string}}) => Promise<{metodos: Array<object>}>} listarMetodosPago
 *   Sólo los métodos activos del actor; no expone token, PAN ni `usuarioId`.
 * @property {(datos: {actor: {id: string, rol: string}, metodoId: string, datos: {alias?: string, predeterminado?: boolean}}) => Promise<{metodo: object}>} actualizarMetodoPago
 *   Sólo el dueño (`403 METODO_PAGO_AJENO`). Exige al menos un campo. Marcar predeterminado
 *   desmarca el anterior de forma atómica; desmarcarlo deja al usuario sin predeterminado.
 * @property {(datos: {actor: {id: string, rol: string}, metodoId: string}) => Promise<void>} eliminarMetodoPago
 *   Sólo el dueño. Borrado lógico: la fila queda para referencias históricas.
 * @property {(datos: {viaje: object, pasajeros: Array<string|object>}) => Promise<{ordenes: Array<object>, total: number, moneda: string, versionParametros: number}>} registrarTarifaFinal
 *   Puerto interno que M6 llama al finalizar. Calcula la tarifa final, crea una orden por
 *   pagador de forma idempotente y, si hay método predeterminado, autoriza y captura en la
 *   pasarela simulada. Un rechazo deja la orden `pendiente` con `PAGO_RECHAZADO`; sin método,
 *   `SIN_METODO_PAGO`. No hace fallar el viaje: M6 absorbe el error en su frontera.
 * @property {(datos: {actor: {id: string, rol: string}, ordenId: string, metodoPagoId?: string}) => Promise<{orden: object}>} pagarOrden
 *   Sólo el pagador. Si la orden ya está `capturada`, la devuelve sin cambios. Usa el método
 *   indicado o el predeterminado activo; ambos deben pertenecer al pagador. Un rechazo
 *   responde `402 PAGO_RECHAZADO` y deja la orden `pendiente` para reintentar.
 * @property {(datos: {actor: {id: string, rol: string}, ordenId: string}) => Promise<{orden: object, operaciones: Array<object>}>} obtenerOrden
 *   Pagador, conductor del viaje o personal de operación. Otro usuario recibe
 *   `403 ORDEN_AJENA`; una orden inexistente, `404 ORDEN_NO_ENCONTRADA`. Las operaciones se
 *   devuelven con su vista pública, sin `datos` ni `actorUsuarioId`.
 * @property {(datos: {ordenId: string}) => Promise<{ordenId: string, usuarioId: string, conductorUsuarioId: string|null, viajeId: string|null, tipo: string, estado: string, importe: number, moneda: string, creadoEn: Date}|null>} obtenerResumenOrden
 *   Lectura interna para M8 (notificaciones): resuelve al dueño de una orden sin un actor
 *   autenticado, porque los eventos de pago del outbox no llevan `usuarioId`. `null` si la
 *   orden no existe; nunca expone `detalle`, métodos de pago ni operaciones.
 * @property {(datos: {actor: {id: string, rol: string}, limite?: number, cursor?: string}) => Promise<{ordenes: Array<object>, siguienteCursor: string|null, total: number}>} listarPagosDeUsuario
 *   Historial del pasajero: sólo sus órdenes, orden `creadoEn DESC, id DESC`, cursor-
 *   desplazamiento y total. El historial financiero completo es de cortes posteriores.
 * @property {(datos: {actor: {id: string, rol: string}, estado?: string|null, tipo?: string|null, usuarioId?: string|null, viajeId?: string|null, desde?: string|null, hasta?: string|null, limite?: number, cursor?: string}) => Promise<{ordenes: Array<object>, siguienteCursor: string|null, total: number}>} listarOrdenesAdministracion
 *   RF-7.7 (corte 4b). Sólo `operador` o `administrador` (`403 ROL_INSUFICIENTE`). Lista
 *   todas las órdenes con filtros opcionales por estado, tipo (`viaje`/`cancelacion`),
 *   pagador, viaje y ventana de días `AAAA-MM-DD` inclusiva en UTC. Orden
 *   `creadoEn DESC, id DESC`, cursor-desplazamiento y total de coincidencias. Revalida los
 *   filtros en el dominio (`400 DATOS_INVALIDOS`) además de Zod.
 * @property {(datos: {actor: {id: string, rol: string}, viajeId: string}) => Promise<{viajeId: string, tarifa?: {importe: number, moneda: string, reglaReparto: string, versionParametros: number|null, cantidadPasajeros: number}, ordenes: Array<object>}>} listarOrdenesDeViaje
 *   Pagador, conductor del viaje o personal. Con órdenes, agrega el resumen `tarifa` (suma de
 *   las partes, moneda, regla, versión de parámetros y cantidad de pagadores). Si el viaje no
 *   tiene órdenes, el personal recibe una lista vacía **sin** `tarifa` y cualquier otro
 *   usuario `404 ORDEN_NO_ENCONTRADA`.
 *
 * @typedef {Object} Reloj
 * @property {() => Date} ahora
 */

export {};
