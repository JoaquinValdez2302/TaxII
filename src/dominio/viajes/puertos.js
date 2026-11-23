/**
 * M6 es propietario de los viajes y de su historial de transiciones (esquema `viajes`).
 * Ningún otro módulo escribe ese esquema.
 *
 * Dependencias hacia otros módulos, siempre por puerto:
 * - M5 (`ServicioDespacho`): `obtenerAsignacion` para construir el viaje,
 *   `completarSolicitud` al finalizarlo (RF-6.5), `cancelarSolicitudDesdeViaje` al cancelarlo
 *   y `reabrirSolicitud` para devolverla al despacho cuando el conductor cancela antes del
 *   inicio (RF-6.7).
 * - M3 (`ServicioConductores`): `liberar` al cerrar el viaje y `obtenerCapacidadVehiculo`
 *   para congelar la capacidad al abrirlo (ADR 9, decisión 2).
 * - M4 (`ServicioMapas`): `estimarRuta` para evaluar el desvío y la demora de un acompañante.
 * - M7 (`ServicioTarifas`): importe del cargo de cancelación, su registro como orden de cobro
 *   y la estimación de la tarifa compartida. El contrato canónico vive en
 *   `src/dominio/tarifas/puertos.js`; M6 sólo declara acá la forma que consume, y el adaptador
 *   real es M7 (`origen: 'tarifas'`).
 *
 * M6 es además el proveedor del puerto `ServicioViajes` que M2 y M3 consumen. Ese contrato
 * está declarado en `src/dominio/clientes/puertos.js` y lo implementa
 * `src/infra/viajes/servicioViajes.js`. En ambos métodos `conductorId` es el **identificador
 * de usuario** del conductor, no el de su perfil de M3.
 *
 * El código de inicio se guarda **sólo como hash SHA-256**. No existe ninguna operación que
 * lo devuelva en claro: el cliente lo recibe una única vez, como valor de retorno de
 * `emitirCodigo` (RF-6.4, ADR 8, decisión 2). El token QR (RF-8.3, ADR 13, decisión 2) sigue
 * la misma regla en `viajes.qr_tokens`: M6 entrega el token en claro una única vez al
 * emitirlo y en la base sólo queda su hash.
 *
 * @typedef {Object} RepositorioViajes
 * @property {(viaje: object) => Promise<object|null>} crear
 *   Inserta el viaje. Devuelve `null` cuando la solicitud ya tenía un viaje (Q-6).
 * @property {(id: string) => Promise<object|null>} buscar
 * @property {(solicitudId: string) => Promise<object|null>} buscarPorSolicitud
 * @property {(datos: {clienteUsuarioId: string, limite: number, desplazamiento: number}) => Promise<{viajes: object[], total: number}>} listarPorCliente
 * @property {(datos: {conductorUsuarioId: string, limite: number, desplazamiento: number}) => Promise<{viajes: object[], total: number}>} listarPorConductor
 *   Historial del conductor. Ordena por `creadoEn DESC` con `id` como desempate estable y
 *   `total` cuenta todos los viajes del conductor, no sólo la página. Sólo consulta el
 *   esquema `viajes`.
 * @property {(datos: {estados: string[]|null, conductorUsuarioId: string|null, clienteUsuarioId: string|null, limite: number, desplazamiento: number}) => Promise<{viajes: object[], total: number}>} listarOperacion
 *   Panel de operación (`GET /operador/viajes`). `estados` nulo significa «sin filtro de
 *   estado» (`todos`). `clienteUsuarioId` incluye al pasajero principal y a los acompañantes
 *   de `viajes.pasajeros`, igual que `listarPorCliente`. Ordena por `creadoEn DESC` con `id`
 *   como desempate estable y `total` cuenta todas las filas que cumplen el filtro, no sólo la
 *   página. Sólo consulta el esquema `viajes`.
 * @property {(clienteUsuarioId: string) => Promise<object|null>} buscarActivoDeCliente
 * @property {(conductorUsuarioId: string) => Promise<object|null>} buscarActivoDeConductor
 * @property {(datos: {viajeId: string, transicion: string, estadoNuevo: string, campos: object, ahora: Date}) => Promise<object|null>} aplicarTransicion
 *   Transición condicional y atómica: exige que el estado actual esté entre los permitidos por
 *   `TRANSICIONES[transicion].desde`. Devuelve `null` si el viaje ya cambió de estado.
 * @property {(datos: {viajeId: string, codigo: string, intentosMaximos: number, ahora: Date}) => Promise<{coincide: boolean, intentos: number, bloqueado: boolean}>} verificarCodigo
 *   Compara contra el hash guardado e incrementa el contador de intentos de forma atómica.
 *   `codigo` ya llega hasheado: el repositorio nunca ve el código en claro.
 * @property {(datos: {viajeId: string, codigoHash: string, ahora: Date}) => Promise<object|null>} emitirCodigo
 *   Reemplaza el hash, marca `codigoEmitido`, y reinicia intentos y bloqueo.
 * @property {(datos: {viajeId: string, tokenHash: string, emitidoEn: Date, expiraEn: Date, creadoPor: string}) => Promise<{id: string, viajeId: string, expiraEn: Date}|null>} guardarTokenQr
 *   Emisión de un token QR (RF-8.3, ADR 13, decisión 2): invalida el token vigente anterior
 *   del viaje (`consumido_en` = `emitidoEn` del nuevo) e inserta la fila nueva, de forma
 *   atómica. Sólo recibe el hash; el token en claro nunca toca el repositorio. El índice
 *   único parcial «un token vigente por viaje» es la última defensa de la invariante.
 *   Devuelve `null` si el viaje no existe.
 * @property {(datos: {viajeId: string, tokenHash: string, ahora: Date}) => Promise<boolean>} consumirTokenQr
 *   Consumo atómico de un solo uso: sólo si hay un token con ese hash, `consumido_en IS NULL`
 *   y `expira_en > ahora`. Devuelve `true` únicamente al ganador de la carrera.
 * @property {(transicion: object) => Promise<object>} registrarTransicion
 *   Asigna la secuencia monótona por viaje que alimenta `Last-Event-ID` del SSE.
 * @property {(datos: {viajeId: string, desdeSecuencia?: number}) => Promise<object[]>} listarTransiciones
 * @property {(viajeId: string) => Promise<object[]>} listarPasajerosActivos
 * @property {(viajeId: string) => Promise<object[]>} listarPasajeros
 *   Todos los acompañantes del viaje, en orden de incorporación. Al finalizar, M6 los usa para
 *   armar la lista de pagadores de la tarifa final; incluye a los que acaban de quedar
 *   `finalizado` por la transición, porque participaron del viaje.
 * @property {(datos: {viajeId: string, clienteUsuarioId: string}) => Promise<boolean>} esPasajeroActivo
 * @property {(datos: {viajeId: string, pasajero: object, capacidadMaxima: number}) => Promise<{pasajero: object|null, motivo: string|null}>} incorporarPasajero
 *   Verifica estado, capacidad y viaje activo del cliente dentro de una transacción con la
 *   fila del viaje bloqueada. Devuelve `motivo` cuando rechaza, sin lanzar errores de dominio.
 *
 * @typedef {Object} ServicioDespacho
 * @property {(datos: {solicitudId: string}) => Promise<object|null>} obtenerAsignacion
 * @property {(datos: {solicitudId: string}) => Promise<object|null>} completarSolicitud
 *   Cierra la solicitud como `completada` sólo si sigue `asignada`; devuelve `null` cuando ya
 *   era terminal. No libera al conductor: eso lo hace M6 con M3.
 * @property {(datos: {solicitudId: string, motivo: string, actorUsuarioId: string, origen: string}) => Promise<object|null>} cancelarSolicitudDesdeViaje
 *   Cierra la solicitud como `cancelada` sólo si sigue activa; devuelve `null` cuando ya era
 *   terminal. No libera al conductor: eso lo hace M6 con M3.
 * @property {(datos: {solicitudId: string, motivo: string}) => Promise<object|null>} reabrirSolicitud
 *
 * @typedef {Object} ServicioTarifas
 *   Contrato canónico en `src/dominio/tarifas/puertos.js`. M6 consume estos métodos.
 * @property {(datos: {viaje: object, motivo: string}) => Promise<{importe: number, moneda: string, origen: string, detalle: object}>} calcularCargoCancelacion
 *   M6 decide si corresponde cargo; M7 sólo pone el precio. Es cálculo puro y se conserva por
 *   compatibilidad con los consumidores que sólo cotizan.
 * @property {(datos: {viaje: object, motivo: string}) => Promise<{importe: number, moneda: string, origen: string, ordenId: string, estado: string, detalle: object}>} registrarCargoCancelacion
 *   RF-7.4. Calcula el mismo importe que `calcularCargoCancelacion` y lo registra como **una**
 *   orden `cancelacion` por viaje, pagador y tipo, sin conductor ni liquidación. Si el pagador
 *   tiene método predeterminado activo, autoriza y captura; si no, la orden queda `pendiente`.
 *   Puede lanzar `503 TARIFA_NO_DISPONIBLE`: M6 absorbe el error, completa la cancelación y
 *   deja `cargoCancelacion.origen = 'no-disponible'` para conciliar.
 * @property {(datos: {viaje: object, ruta: object, cantidadPasajeros: number}) => Promise<{importe: number, moneda: string, origen: string, reglaReparto: string, detalle: object}>} estimarViajeCompartido
 * @property {(datos: {viaje: object, pasajeros: Array<string|object>}) => Promise<{ordenes: Array<object>, total: number, moneda: string, versionParametros: number}>} registrarTarifaFinal
 *   RF-7.3/RF-7.6. Se llama al finalizar, después de completar la solicitud y liberar al
 *   conductor. Crea una orden por pagador de forma idempotente y, si hay método
 *   predeterminado, autoriza y captura en la pasarela simulada. Puede lanzar: M6 absorbe el
 *   error en la frontera para que el viaje permanezca finalizado y la orden se reintente.
 *
 * @typedef {Object} BusEventos
 * @property {(viajeId: string, evento: object) => void} publicar
 * @property {(viajeId: string, escucha: (evento: object) => void) => () => void} suscribir
 *
 * @typedef {Object} ConfiguracionViajes
 * @property {number} graciaCancelacionMs Ventana sin cargo desde la creación del viaje.
 * @property {number} intentosCodigoMaximos Intentos fallidos admitidos antes de bloquear.
 * @property {number} compartidoDesvioMaximoM Desvío máximo admitido para incorporar (ADR 9).
 * @property {number} compartidoDemoraMaximaS Demora máxima admitida para incorporar (ADR 9).
 * @property {number} [ttlQrMs] Vigencia del token QR emitido para iniciar el viaje (RF-8.3).
 *   Opcional: si el armado no la pasa, el servicio usa 300000 ms (`VIAJES_QR_TTL_MS`).
 */
export {};
