/**
 * M4 es propietario de las posiciones de los conductores. Ningún otro módulo
 * consulta el esquema `ubicacion`; M5 obtiene candidatos mediante el caso de uso
 * buscarCercanos y M6 podrá leer el historial mediante un puerto futuro.
 *
 * @typedef {Object} Posicion
 * @property {string} conductorUsuarioId
 * @property {number} latitud
 * @property {number} longitud
 * @property {number|null} exactitudM
 * @property {number|null} rumbo
 * @property {string} geohash
 * @property {Date} registradaEn
 * @property {Date} recibidaEn
 *
 * @typedef {Object} RepositorioUbicaciones
 * @property {(posicion: object) => Promise<Posicion|null>} guardarPosicion
 *   Upsert de la posición vigente e inserción en el historial. Devuelve `null`
 *   cuando la posición es más antigua que la vigente (fuera de orden).
 * @property {(usuarioId: string) => Promise<Posicion|null>} obtenerVigente
 * @property {(datos: {geohashes: string[], desde: Date}) => Promise<Posicion[]>} buscarVigentesEnCeldas
 * @property {(datos: {hasta: Date}) => Promise<number>} limpiarExpiradas
 * @property {(datos: {hasta: Date}) => Promise<number>} podarHistorial
 *
 * @typedef {Object} ServicioMapas
 * @property {(datos: {direccion: string}) => Promise<{direccionNormalizada: string, latitud: number, longitud: number}|null>} geocodificar
 * @property {(datos: {origen: object, destino: object}) => Promise<{distanciaMetros: number, duracionSegundos: number}>} estimarRuta
 */
export {};
