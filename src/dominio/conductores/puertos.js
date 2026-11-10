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
 */
export {};
