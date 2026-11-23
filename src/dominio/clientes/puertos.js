/**
 * Puertos del módulo de clientes. El dominio sólo conoce estas operaciones;
 * las implementaciones concretas viven en src/infra.
 *
 * @typedef {Object} RepositorioClientes
 * @property {(usuarioId: string) => Promise<import('./Cliente.js').Cliente|null>} buscarPorUsuarioId
 * @property {(id: string) => Promise<import('./Cliente.js').Cliente|null>} buscarPorId
 * @property {(cliente: import('./Cliente.js').Cliente) => Promise<import('./Cliente.js').Cliente>} guardar
 *
 * @typedef {Object} RepositorioDirecciones
 * @property {(clienteId: string) => Promise<import('./DireccionFrecuente.js').DireccionFrecuente[]>} listarPorCliente
 * @property {(id: string) => Promise<import('./DireccionFrecuente.js').DireccionFrecuente|null>} buscarPorId
 * @property {(clienteId: string, etiqueta: string) => Promise<import('./DireccionFrecuente.js').DireccionFrecuente|null>} buscarPorEtiqueta
 * @property {(clienteId: string) => Promise<number>} contarPorCliente
 * @property {(direccion: import('./DireccionFrecuente.js').DireccionFrecuente) => Promise<void>} guardar
 * @property {(direccion: import('./DireccionFrecuente.js').DireccionFrecuente) => Promise<void>} actualizar
 * @property {(id: string) => Promise<boolean>} eliminar
 *
 * @typedef {Object} RepositorioPreferencias
 * @property {(clienteId: string) => Promise<import('./PreferenciasCliente.js').PreferenciasCliente|null>} buscarPorCliente
 * @property {(preferencias: import('./PreferenciasCliente.js').PreferenciasCliente) => Promise<void>} guardar
 *
 * @typedef {Object} RepositorioCalificaciones
 * @property {(clienteId: string, viajeId: string) => Promise<import('./CalificacionConductor.js').CalificacionConductor|null>} buscarPorClienteYViaje
 * @property {(clienteId: string, limite?: number) => Promise<import('./CalificacionConductor.js').CalificacionConductor[]>} listarPorCliente
 * @property {(calificacion: import('./CalificacionConductor.js').CalificacionConductor) => Promise<void>} guardar
 *
 * @typedef {Object} ServicioIdentidad
 * @property {(usuarioId: string) => Promise<{id: string, email: string, nombre: string, rol: string, estado: string, creadoEn: Date}|null>} obtenerUsuario
 * @property {(usuarioIds: string[]) => Promise<Array<{id: string, email: string, nombre: string, rol: string, estado: string, creadoEn: Date}>>} obtenerUsuarios
 *   Lectura en lote para listados administrativos; nunca expone hash, sesiones ni tokens.
 *
 * @typedef {Object} Viaje
 * @property {string} id
 * @property {string} usuarioId Identificador de usuario del pasajero principal.
 * @property {string} conductorId Identificador de usuario del conductor.
 * @property {string} estado
 * @property {{latitud: number, longitud: number, direccion: string|null}} origen
 * @property {{latitud: number, longitud: number, direccion: string|null}} destino
 * @property {{distanciaMetros: number, duracionSegundos: number}} estimacion
 * @property {{distanciaMetros: number, duracionSegundos: number, observaciones?: string|null}|null} recorrido
 * @property {number} capacidadPasajeros
 * @property {Date} creadoEn
 * @property {Date|null} finalizadoEn
 *
 * @typedef {Object} ServicioViajes
 * @property {(datos: {usuarioId: string, limite: number, cursor?: string}) => Promise<{viajes: Viaje[], siguienteCursor: string|null}>} listarHistorialCliente
 * @property {(datos: {conductorUsuarioId: string, limite: number, desplazamiento: number}) => Promise<{viajes: Viaje[], total: number}>} listarHistorialConductor
 *   Página y total de los viajes del conductor, ordenados por `creadoEn DESC` con `id DESC`
 *   como desempate estable. M6 devuelve el desplazamiento ya resuelto y el total; M3 es quien
 *   decide el `siguienteCursor`, igual que en sus otras colas paginadas.
 * @property {(datos: {viajeId: string}) => Promise<Viaje|null>} obtenerViajeParaCalificar
 *
 * @typedef {Object} Reloj
 * @property {() => Date} ahora
 */

export {};
