/**
 * Puertos del módulo de notificaciones (M8, ADR 12 y ADR 13). M8 es un consumidor de eventos,
 * no un orquestador: no consulta tablas de otros módulos; recibe eventos durables y pide datos
 * a los módulos dueños a través de los puertos `ServicioViajesConsulta`, `ServicioQrViajes` y
 * `ServicioTarifasConsulta`.
 *
 * Dependencias hacia otros módulos, siempre por puerto:
 * - M6 (`ServicioQrViajes`): `emitirTokenQr` para envolver el token opaco en un QR. El token
 *   viaja una única vez, de M6 al pasajero; M8 sólo recibe `{viajeId, tokenId, expiraEn}`.
 * - M6 (`ServicioViajesConsulta`): participantes y vista del viaje para notificar, armar
 *   comprobantes y autorizar tickets.
 * - M7 (`ServicioTarifasConsulta`): dueño y resumen de una orden de cobro, porque los eventos
 *   de pago del outbox no llevan `usuarioId` (ADR 13, decisión 1).
 * - M1/M2/M3 (`ServicioContactos`, armado en composición sobre `ServicioIdentidad` y los
 *   repositorios de clientes y conductores): email, teléfono y canal preferido.
 */

/**
 * @typedef {Object} RepositorioNotificaciones
 * @property {(notificacion: import('./modelos.js').Notificacion) => Promise<import('./modelos.js').Notificacion|null>} guardarNotificacion
 *   Inserta en `pendiente`. Devuelve `null` si ya existe la clave de negocio
 *   `(eventoId, destinatarioUsuarioId, tipo)`: un redelivery no duplica la notificación.
 * @property {(id: string) => Promise<import('./modelos.js').Notificacion|null>} obtenerNotificacion
 * @property {(datos: {destinatarioUsuarioId: string, limite: number, antesDe?: Date}) => Promise<import('./modelos.js').Notificacion[]>} listarNotificaciones
 *   Propias del destinatario, orden `creadoEn DESC, id DESC`. `antesDe` (exclusivo) pagina
 *   hacia atrás con un cursor de instante.
 * @property {(datos: {notificacionId: string, estado: string, errorCodigo?: string|null, creadoEn: Date}) => Promise<import('./modelos.js').IntentoNotificacion>} registrarIntento
 *   Asigna el `numero` del intento de forma atómica (`COALESCE(MAX(numero), 0) + 1`), con el
 *   índice `UNIQUE(notificacionId, numero)` como última defensa ante dos registros
 *   simultáneos. El dominio no calcula el número: el repositorio es la única fuente.
 * @property {(datos: {notificacionId: string}) => Promise<import('./modelos.js').IntentoNotificacion[]>} listarIntentos
 *   Intentos de una notificación en orden `numero ASC` (seguimiento de entregas, RF-8.6).
 * @property {(datos: {notificacionId: string, enviadoEn: Date, actualizadoEn: Date}) => Promise<import('./modelos.js').Notificacion|null>} marcarEnviada
 *   `pendiente` → `enviada`. Devuelve `null` si la notificación no existe.
 * @property {(datos: {notificacionId: string, errorCodigo: string, actualizadoEn: Date}) => Promise<import('./modelos.js').Notificacion|null>} marcarFallida
 *   Marca `fallida` e incrementa `reintentos`. El código del error queda en el intento; la
 *   notificación sólo acumula reintentos para el backoff.
 * @property {(datos: {ahora: Date, baseMs: number, maximo: number, limite: number}) => Promise<import('./modelos.js').Notificacion[]>} listarParaReintentar
 *   Notificaciones `fallida` con `reintentos < maximo` y
 *   `actualizadoEn + baseMs * 2^reintentos <= ahora`, en orden de antigüedad ascendente.
 *
 * @typedef {Object} RepositorioEventosProcesados
 * @property {(datos: {eventoId: string, tipo: string, procesadoEn: Date}) => Promise<boolean>} marcarProcesado
 *   Deduplicación por `eventoId` (ADR 12). Devuelve `false` si la fila ya existía.
 * @property {(eventoId: string) => Promise<boolean>} estaProcesado
 *
 * @typedef {Object} RepositorioComprobantes
 * @property {(datos: {id: string, referenciaTipo: string, referenciaId: string, usuarioId: string, pdfBytes: Buffer, hashPdf: string, creadoEn: Date}) => Promise<import('./modelos.js').Comprobante|null>} guardarComprobante
 *   Un PDF por `(referenciaTipo, referenciaId, usuarioId)`. Devuelve `null` si ya existía.
 * @property {(datos: {referenciaTipo: string, referenciaId: string, usuarioId: string}) => Promise<import('./modelos.js').Comprobante|null>} buscarPorReferencia
 *   Metadatos del comprobante existente para la clave de negocio, sin leer el PDF.
 * @property {(id: string) => Promise<import('./modelos.js').Comprobante|null>} obtenerComprobante
 * @property {(datos: {usuarioId: string, limite: number}) => Promise<import('./modelos.js').Comprobante[]>} listarComprobantes
 * @property {(comprobanteId: string) => Promise<Buffer|null>} obtenerPdf
 *
 * @typedef {Object} RepositorioQrs
 * @property {(qr: import('./modelos.js').QrVerificacion) => Promise<import('./modelos.js').QrVerificacion>} guardarQr
 *   Guarda la emisión de un QR. El token de M6 nunca se persiste en M8: sólo `tokenId`.
 *
 * @typedef {Object} RepositorioTickets
 * @property {(ticket: import('./modelos.js').Ticket) => Promise<import('./modelos.js').Ticket>} guardarTicket
 * @property {(id: string) => Promise<import('./modelos.js').Ticket|null>} obtenerTicket
 * @property {(datos: {usuarioId?: string|null, limite: number}) => Promise<import('./modelos.js').Ticket[]>} listarTickets
 *   Sin `usuarioId` lista todos (personal de operación); con él, sólo los creados por el
 *   usuario. Orden `creadoEn DESC, id DESC`.
 * @property {(datos: {ticketId: string, estadoEsperado: string, estadoNuevo: string, asignadoAUsuarioId?: string|null, cerradoEn?: Date|null, actualizadoEn: Date}) => Promise<import('./modelos.js').Ticket|null>} actualizarEstado
 *   Transición condicional y atómica: `UPDATE ... WHERE id = $1 AND estado = $2`. Devuelve
 *   `null` si el ticket cambió de estado mientras se procesaba la operación.
 * @property {(datos: {ticketId: string, estadoAnterior: string|null, estadoNuevo: string, actorUsuarioId: string|null, creadoEn: Date}) => Promise<void>} guardarHistorial
 *   Registro inmutable de cada cambio; la fila de creación lleva `estadoAnterior` nulo.
 *
 * @typedef {Object} NotificadorCanal
 * @property {(datos: {destinatario: {usuarioId: string, email: string, telefono: string|null}, canal: string, tipo: string, asunto: string, cuerpo: string, referencia: object|null}) => Promise<{exito: boolean, errorCodigo?: string}>} enviar
 *   Simulado en este corte (memoria y log): nunca lanza; un fallo vuelve como
 *   `{exito: false, errorCodigo}`.
 *
 * @typedef {Object} GeneradorComprobante
 * @property {(datos: {tipo: string, datos: object}) => Promise<{pdf: Buffer, hash: string}>} generar
 *   Determinista para los mismos datos. Nunca lanza: ante datos inválidos devuelve un PDF
 *   mínimo. `hash` es el SHA-256 hexadecimal de los bytes.
 *
 * @typedef {Object} ProveedorQr
 * @property {(datos: {texto: string}) => Promise<{png: Buffer, dataUrl: string}>} generarPng
 *   Codifica el texto en un QR PNG. El texto es el token de M6 y nunca se registra.
 *
 * @typedef {Object} ServicioContactos
 * @property {(usuarioId: string) => Promise<{usuarioId: string, email: string, telefono: string|null, nombre: string, rol: string, estado: string, canalPreferido: string}|null>} obtenerContacto
 *   Resuelve email, teléfono y canal preferido de un usuario. `null` si el usuario no existe.
 * @property {(usuarioIds: string[]) => Promise<Array<{usuarioId: string, email: string, telefono: string|null, nombre: string, rol: string, estado: string, canalPreferido: string}>>} obtenerContactos
 *   Lectura en lote; omite los usuarios sin contacto.
 *
 * @typedef {Object} ServicioQrViajes
 * @property {(datos: {viajeId: string, solicitanteUsuarioId: string}) => Promise<{viajeId: string, tokenId: string, token: string, expiraEn: Date}|null>} emitirTokenQr
 *   Puerto de M6 (ADR 13, decisión 2). El token en claro sale una única vez hacia M8 y nunca
 *   se persiste ni se registra; `null` cuando no se puede emitir.
 *
 * @typedef {Object} ServicioViajesConsulta
 * @property {(datos: {viajeId: string}) => Promise<{viajeId: string, clienteUsuarioId: string|null, conductorUsuarioId: string|null, clienteUsuarioIds: string[], estado: string|null}|null>} obtenerParticipantes
 *   Participantes de un viaje para elegir destinatarios y autorizar tickets. `null` si el
 *   viaje no existe. `clienteUsuarioIds` incluye al pasajero principal y a los acompañantes.
 * @property {(datos: {viajeId: string, solicitanteUsuarioId: string}) => Promise<object|null>} aVistaDeViaje
 *   Vista del viaje para generar un comprobante, con la pertenencia verificada contra el
 *   pasajero principal (lanza `VIAJE_AJENO` si el solicitante no lo es; `null` si no existe).
 *
 * @typedef {Object} ServicioTarifasConsulta
 * @property {(datos: {ordenId: string}) => Promise<{ordenId: string, usuarioId: string, conductorUsuarioId: string|null, viajeId: string|null, tipo: string, estado: string, importe: number, moneda: string, creadoEn: Date}|null>} obtenerResumenOrden
 *   Resumen no sensible de una orden para resolver al dueño de los eventos de pago. `null`
 *   si la orden no existe. Lo expone el servicio de M7 (`obtenerResumenOrden`).
 *
 * @typedef {Object} Reloj
 * @property {() => Date} ahora
 *
 * @typedef {Object} ConfiguracionNotificaciones
 * @property {number} [reintentosMaximos] Reintentos automáticos antes de abandonar (default 5).
 * @property {number} [reintentoBaseMs] Base del backoff exponencial en milisegundos (default 60000).
 * @property {number} [lote] Máximo de notificaciones por pasada de reintentos (default 100).
 */

export {};
