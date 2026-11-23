/**
 * M4 es propietario de las posiciones de los conductores. Ningún otro módulo consulta el
 * esquema `ubicacion`: M5 obtiene candidatos mediante `buscarCercanos` y M6 lee la posición
 * vigente mediante `obtenerPosicionDeConductor`, el puerto interno que este comentario
 * anticipaba. Ninguno de los dos recibe `actor`, porque los llama otro módulo del sistema y
 * no un usuario; la ruta pública `obtenerPosicionVigente` sí verifica al actor.
 *
 * En sentido inverso, M4 avisa cada posición guardada por el puerto `ServicioViajes`
 * (`publicarPosicionDeConductor`) para el seguimiento en vivo del ADR 8, decisión 5. M4 no
 * sabe qué es un viaje: del otro lado del puerto M6 decide si a alguien le importa.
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
 * @property {(posiciones: object[]) => Promise<(Posicion|null)[]>} guardarPosiciones
 *   Versión agrupada de `guardarPosicion`. Devuelve un resultado por posición,
 *   en el mismo orden; `null` significa posición antigua o superada por otra
 *   posición más nueva del mismo conductor dentro del lote.
 * @property {(usuarioId: string) => Promise<Posicion|null>} obtenerVigente
 * @property {(datos: {geohashes: string[], desde: Date}) => Promise<Posicion[]>} buscarVigentesEnCeldas
 * @property {(datos: {hasta: Date}) => Promise<number>} limpiarExpiradas
 * @property {(datos: {hasta: Date}) => Promise<number>} podarHistorial
 *
 * @typedef {Object} HistorialUbicaciones
 *   Historial durable de posiciones. Sólo escribe y poda `historial_posiciones`; nunca toca
 *   la posición vigente. El repositorio de vigencia (PostgreSQL o Redis, ADR 12) delega acá
 *   la persistencia de las posiciones aceptadas.
 * @property {(posicion: object) => Promise<void>} guardarPosicion
 *   Inserta una posición en el historial con un id generado por la aplicación.
 * @property {(posiciones: object[]) => Promise<void>} guardarPosiciones
 *   Inserta un lote en el historial. Sin posiciones devuelve `[]` sin consultar.
 * @property {(datos: {hasta: Date}) => Promise<number>} podarHistorial
 *   Elimina las posiciones recibidas antes de `hasta` y devuelve la cantidad.
 *
 * @typedef {Object} ServicioMapas
 * @property {(datos: {direccion: string}) => Promise<{direccionNormalizada: string, latitud: number, longitud: number}|null>} geocodificar
 * @property {(datos: {origen: object, destino: object}) => Promise<{distanciaMetros: number, duracionSegundos: number}>} estimarRuta
 */
export {};
