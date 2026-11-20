/**
 * M5 es propietario de las solicitudes de despacho, las ofertas y los eventos de despacho.
 * Ningún otro módulo escribe el esquema `despacho`.
 *
 * Dependencias hacia otros módulos, siempre por puerto:
 * - M3 (`ServicioConductores`): reserva, ocupación y liberación del conductor. El orden de
 *   adquisición está fijado por el ADR 4: primero el conductor, después la solicitud.
 * - M4 (`ServicioUbicacion`): candidatos cercanos, sin coordenadas (RF-4.7).
 * - M4 (`ServicioMapas`): estimación de distancia y duración del recorrido.
 * - M6 consume `obtenerAsignacion` para construir el viaje, `completarSolicitud` al
 *   finalizarlo y `cancelarSolicitudDesdeViaje` al cancelarlo; M9 llamará a
 *   `crearSolicitudDesdeReserva` para la activación idempotente (RF-9.9, RF-9.10).
 *
 * @typedef {Object} Punto
 * @property {number} latitud
 * @property {number} longitud
 * @property {string|null} direccion
 *
 * @typedef {Object} Estimacion
 * @property {number} distanciaMetros
 * @property {number} duracionSegundos
 *
 * @typedef {Object} RepositorioDespacho
 * @property {(solicitud: object) => Promise<object|null>} crearSolicitud
 *   Inserta la solicitud. Devuelve `null` cuando el cliente ya tiene una solicitud activa.
 * @property {(id: string) => Promise<object|null>} buscarSolicitud
 * @property {(reservaId: string) => Promise<object|null>} buscarSolicitudPorReserva
 * @property {(clienteUsuarioId: string) => Promise<object|null>} buscarSolicitudActivaDeCliente
 * @property {(datos: {clienteUsuarioId: string, limite: number}) => Promise<object[]>} listarSolicitudesDeCliente
 * @property {(datos: {estados: string[]|null, clienteUsuarioId: string|null, limite: number, desplazamiento: number, ahora: Date}) => Promise<{solicitudes: object[], total: number}>} listarOperacion
 *   Cola de operación (`GET /operador/solicitudes`). `estados` nulo significa «sin filtro de
 *   estado» (`todas`). Cada fila es `{ solicitud, ofertasEmitidas, ofertasVigentes }`:
 *   `ofertasEmitidas` cuenta todas las ofertas de la solicitud y `ofertasVigentes` sólo las
 *   que siguen `ofrecida` con `venceEn` posterior a `ahora`, sin depender de que la tarea de
 *   vencimientos ya haya corrido. Ordena por `creadoEn ASC` con `id` como desempate estable y
 *   `total` cuenta todas las solicitudes que cumplen el filtro, no sólo la página. Sólo
 *   consulta el esquema `despacho`.
 * @property {(ofertas: object[]) => Promise<object[]>} guardarOfertas
 * @property {(id: string) => Promise<object|null>} buscarOferta
 * @property {(solicitudId: string) => Promise<string[]>} listarConductoresOfertados
 * @property {(datos: {conductorUsuarioId: string, ahora: Date}) => Promise<object[]>} listarOfertasVigentesDeConductor
 * @property {(datos: {ofertaId: string, estado: string, ahora: Date}) => Promise<object|null>} responderOferta
 *   Transición condicional desde `ofrecida`. Devuelve `null` si la oferta ya no estaba vigente.
 * @property {(datos: {solicitudId: string, ofertaId: string, conductorUsuarioId: string, vehiculoId: string, ahora: Date}) => Promise<object|null>} asignar
 *   Reclamo atómico de la solicitud. Bloquea la fila, exige estado `buscando` y oferta
 *   `ofrecida`, marca la oferta aceptada y descarta las restantes. Devuelve `null` cuando
 *   otro conductor ganó la carrera o el cliente canceló.
 * @property {(datos: {solicitudId: string, motivo: string, actorUsuarioId: string, ahora: Date}) => Promise<object|null>} cancelar
 *   Transición condicional desde `buscando` o `asignada` a `cancelada`. Devuelve `null` si
 *   la solicitud ya era terminal.
 * @property {(datos: {solicitudId: string, ahora: Date}) => Promise<object|null>} completar
 *   Transición condicional desde `asignada` a `completada`, con `cerradaEn` y
 *   `motivoCierre`. Devuelve `null` si la solicitud ya era terminal (RF-6.5).
 * @property {(datos: {solicitudId: string, buscaHasta: Date, ahora: Date}) => Promise<object|null>} reabrir
 *   Transición condicional desde `asignada` de vuelta a `buscando`, limpiando conductor y
 *   vehículo. Devuelve `null` si la solicitud ya no estaba asignada (RF-6.7).
 * @property {(datos: {hasta: Date}) => Promise<object[]>} vencerOfertas
 * @property {(datos: {hasta: Date}) => Promise<object[]>} cerrarBusquedasAgotadas
 * @property {(datos: {ahora: Date}) => Promise<object[]>} listarBuscandoSinOfertasVigentes
 * @property {(evento: object) => Promise<object>} registrarEvento
 * @property {(solicitudId: string) => Promise<object[]>} listarEventos
 *
 * @typedef {Object} ServicioUbicacion
 * @property {(datos: {origen: Punto, radio?: number, tipoVehiculo?: string|null, plazas?: number, accesible?: boolean}) => Promise<{origen: Punto, radio: number, candidatos: object[]}>} buscarCercanos
 *
 * @typedef {Object} ConfiguracionDespacho
 * @property {number} ofertaTtlMs Vigencia de cada oferta (RF-5.4).
 * @property {number} busquedaMs Ventana total de búsqueda antes de cerrar por RF-5.8.
 * @property {number} ofertasSimultaneas Cantidad máxima de ofertas vigentes por ronda.
 * @property {number} radioBusquedaM Radio de búsqueda de candidatos.
 */
export {};
