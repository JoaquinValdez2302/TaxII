/**
 * M7 es propietario del esquema `tarifas` (parámetros versionados y cotizaciones). Ningún
 * otro módulo escribe ni consulta ese esquema: M6 consume el puerto `ServicioTarifas` que se
 * declara acá y es el contrato canónico.
 *
 * Dependencias de M7:
 * - `ServicioMapas` (M4), **directamente**, para estimar distancia y duración. Se usa el
 *   puerto compartido y no el servicio de ubicación para no agregar la arista
 *   M3 → M6 → M7 → M4 → M3 al ciclo que ya se rompe en composición (ADR 6 y ADR 8).
 * - `Reloj` para la vigencia de las cotizaciones.
 *
 * Este corte implementa parámetros y cotizaciones. No hay medios de pago, órdenes,
 * autorizaciones, capturas, reintegros ni liquidaciones: los métodos que los necesiten se
 * agregarán en los cortes siguientes con sus propias claves de idempotencia.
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
 *   el tope configurado. `origen` vale `tarifas`.
 * @property {(datos: {ruta: {distanciaMetros: number, duracionSegundos: number}, cantidadPasajeros: number}) => Promise<{importe: number, moneda: string, origen: string, reglaReparto: string, detalle: object}>} estimarViajeCompartido
 *   Estimación por pasajero de la variante C. La cotización muestra un importe redondeado al
 *   centavo; `calcularTarifaFinal` es la que garantiza el reparto exacto (ADR 9, adenda M7).
 *
 * @typedef {Object} Reloj
 * @property {() => Date} ahora
 */

export {};
