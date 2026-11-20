/**
 * M3 es propietario de perfiles, vehículos, documentos y ocupación.
 * M4 consulta evaluarCandidato antes de ofrecer un conductor geográficamente cercano.
 * M5 reclama al conductor con reservar y lo marca ocupado con ocupar; si pierde la carrera
 * de asignación deshace su reserva con liberarReserva, que devuelve al conductor a
 * `disponible` en lugar de sacarlo de servicio.
 * M6 libera al concluir/cancelar el viaje; ninguna capa ajena escribe las tablas de M3.
 * Todas las transiciones de ocupación deben ser condicionales y atómicas en PostgreSQL.
 *
 * @typedef {Object} ServicioConductores
 * @property {(datos: {usuarioId:string, tipo?:'auto'|'moto', plazas?:number, accesible?:boolean}) => Promise<object>} evaluarCandidato
 * @property {(datos: {usuarioId:string, tipo?:'auto'|'moto', plazas?:number, accesible?:boolean}) => Promise<boolean>} reservar
 * @property {(datos: {usuarioId:string}) => Promise<boolean>} ocupar
 * @property {(datos: {usuarioId:string}) => Promise<boolean>} liberar
 * @property {(datos: {usuarioId:string}) => Promise<boolean>} liberarReserva
 * @property {(datos: {usuarioId:string}) => Promise<{usuarioId:string, estadoOperativo:string, vehiculoActivoId:string|null}|null>} consultarEstadoOperativo
 * @property {(datos: {usuarioId:string, vehiculoId?:string}) => Promise<number|null>} obtenerCapacidadVehiculo
 *   Capacidad congelada del vehículo activo o del indicado. M6 la guarda al abrir el viaje.
 *
 * @typedef {Object} ServicioIdentidadConductores
 * @property {(usuarioId:string) => Promise<{id:string, email:string, nombre:string, rol:string, estado:string, creadoEn:Date}|null>} obtenerUsuario
 * @property {(usuarioIds:string[]) => Promise<Array<{id:string, email:string, nombre:string, rol:string, estado:string, creadoEn:Date}>>} obtenerUsuarios
 *   Lectura en lote para composiciones de listados; M1 sigue siendo el dueño de la identidad.
 *
 * @typedef {Object} FilaAdministracionConductor
 * @property {import('./modelos.js').Conductor} perfil
 * @property {boolean} licenciaVigente
 * @property {number} vehiculos
 * @property {number} vehiculosPendientes
 *
 * @typedef {Object} FilaAdministracionVehiculo
 * @property {import('./modelos.js').Vehiculo} vehiculo
 * @property {string|null} conductorUsuarioId
 *   Usuario dueño del perfil, resuelto dentro del esquema `conductores`.
 * @property {boolean} licenciaVigente
 * @property {boolean} seguroVigente
 * @property {boolean} cedulaVigente
 *
 * @typedef {Object} RepositorioConductores
 * @property {(datos: {estadoHabilitacion:string|null, estadoOperativo:string|null, limite:number, desplazamiento:number, ahora:Date}) => Promise<{filas:FilaAdministracionConductor[], total:number}>} listarAdministracion
 *   Página y total de perfiles que cumplen los filtros, ordenados por `creadoEn ASC`.
 * @property {(datos: {estadoHabilitacion:string|null, conductorUsuarioId:string|null, limite:number, desplazamiento:number, ahora:Date}) => Promise<{filas:FilaAdministracionVehiculo[], total:number}>} listarVehiculosAdministracion
 *   Página y total de vehículos que cumplen los filtros, ordenados por `creadoEn ASC`
 *   con desempate por `id`, incluida la vigencia documental calculada por M3.
 */
export {};
