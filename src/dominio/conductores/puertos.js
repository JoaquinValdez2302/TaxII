/**
 * M3 es propietario de perfiles, vehículos, documentos y ocupación.
 * M4 consulta evaluarCandidato antes de ofrecer un conductor geográficamente cercano.
 * M5 reclama al conductor con reservar y lo marca ocupado con ocupar.
 * M6 libera al concluir/cancelar el viaje; ninguna capa ajena escribe las tablas de M3.
 * Todas las transiciones de ocupación deben ser condicionales y atómicas en PostgreSQL.
 *
 * @typedef {Object} ServicioConductores
 * @property {(datos: {usuarioId:string, tipo?:'auto'|'moto', plazas?:number, accesible?:boolean}) => Promise<object>} evaluarCandidato
 * @property {(datos: {usuarioId:string, tipo?:'auto'|'moto', plazas?:number, accesible?:boolean}) => Promise<boolean>} reservar
 * @property {(datos: {usuarioId:string}) => Promise<boolean>} ocupar
 * @property {(datos: {usuarioId:string}) => Promise<boolean>} liberar
 * @property {(datos: {usuarioId:string}) => Promise<{usuarioId:string, estadoOperativo:string, vehiculoActivoId:string|null}|null>} consultarEstadoOperativo
 */
export {};
