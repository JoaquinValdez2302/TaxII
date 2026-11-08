/**
 * M6 es propietario de los viajes y de su historial de transiciones (esquema `viajes`).
 * Ningún otro módulo escribe ese esquema.
 *
 * Dependencias hacia otros módulos, siempre por puerto:
 * - M5 (`ServicioDespacho`): `obtenerAsignacion` para construir el viaje y `reabrirSolicitud`
 *   para devolverla al despacho cuando el conductor cancela (RF-6.7).
 * - M3 (`ServicioConductores`): `liberar` al cerrar el viaje.
 * - M7 (`ServicioTarifas`): importe del cargo de cancelación. Hasta que M7 exista, el
 *   adaptador es local y determinista (ADR 8, decisión 3).
 *
 * M6 es además el proveedor del puerto `ServicioViajes` que M2 y M3 consumen. Ese contrato
 * está declarado en `src/dominio/clientes/puertos.js` y lo implementa
 * `src/infra/viajes/servicioViajes.js`. En ambos métodos `conductorId` es el **identificador
 * de usuario** del conductor, no el de su perfil de M3.
 *
 * El código de inicio se guarda **sólo como hash SHA-256**. No existe ninguna operación que
 * lo devuelva en claro: el cliente lo recibe una única vez, como valor de retorno de
 * `emitirCodigo` (RF-6.4, ADR 8, decisión 2).
 *
 * @typedef {Object} RepositorioViajes
 * @property {(viaje: object) => Promise<object|null>} crear
 *   Inserta el viaje. Devuelve `null` cuando la solicitud ya tenía un viaje (Q-6).
 * @property {(id: string) => Promise<object|null>} buscar
 * @property {(solicitudId: string) => Promise<object|null>} buscarPorSolicitud
 * @property {(datos: {clienteUsuarioId: string, limite: number, desplazamiento: number}) => Promise<{viajes: object[], total: number}>} listarPorCliente
 * @property {(datos: {conductorUsuarioId: string, limite: number}) => Promise<object[]>} listarPorConductor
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
 * @property {(transicion: object) => Promise<object>} registrarTransicion
 *   Asigna la secuencia monótona por viaje que alimenta `Last-Event-ID` del SSE.
 * @property {(datos: {viajeId: string, desdeSecuencia?: number}) => Promise<object[]>} listarTransiciones
 *
 * @typedef {Object} ServicioDespacho
 * @property {(datos: {solicitudId: string}) => Promise<object|null>} obtenerAsignacion
 * @property {(datos: {solicitudId: string, motivo: string}) => Promise<object|null>} reabrirSolicitud
 *
 * @typedef {Object} ServicioTarifas
 * @property {(datos: {viaje: object, motivo: string}) => Promise<{importe: number, moneda: string, origen: string}>} calcularCargoCancelacion
 *
 * @typedef {Object} BusEventos
 * @property {(viajeId: string, evento: object) => void} publicar
 * @property {(viajeId: string, escucha: (evento: object) => void) => () => void} suscribir
 *
 * @typedef {Object} ConfiguracionViajes
 * @property {number} graciaCancelacionMs Ventana sin cargo desde la creación del viaje.
 * @property {number} intentosCodigoMaximos Intentos fallidos admitidos antes de bloquear.
 */
export {};
