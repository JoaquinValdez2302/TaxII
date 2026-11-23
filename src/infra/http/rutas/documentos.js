import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  consultaComprobantes, esquemaUuid, parametroViajeDocumentos,
} from './esquemasNotificaciones.js';

/**
 * Documentos del viajero (M8, ADR 13, decisiones 2 y 4): el QR de verificación y los
 * comprobantes PDF. La pertenencia se resuelve en el dominio contra el actor del token: el
 * dueño del comprobante es el pasajero del viaje y un tercero recibe
 * `403 COMPROBANTE_AJENO`; un comprobante inexistente, `404 COMPROBANTE_NO_DISPONIBLE`.
 *
 * El comprobante se genera una sola vez por `(referenciaTipo, referenciaId, usuarioId)` —la
 * deduplicación vive en el repositorio—, así que `POST /comprobantes/viajes/{viajeId}` acepta
 * `Idempotency-Key` con alcance por pasajero y viaje. La entrega del PDF responde
 * `application/pdf` con los bytes, nunca JSON.
 *
 * `POST /qr/viajes/{viajeId}` **no** usa `Idempotency-Key` (ADR 13, decisión 2): cada llamada
 * emite un token QR nuevo de un solo uso y la idempotencia persistiría el data URL —una
 * imagen derivada del secreto— en `identidad.idempotencia` y lo devolvería en cada replay. El
 * token en claro sólo llega al proveedor del QR; la respuesta entrega `tokenId`, la referencia
 * de M6, y nunca el token.
 */
export function crearRutasDocumentos({ casos, autenticar, ejecutarIdempotente }) {
  const router = Router();
  const autenticados = [
    autenticar,
    autorizar('pasajero', 'chofer', 'operador', 'administrador'),
  ];
  const pasajero = [autenticar, autorizar('pasajero')];

  /**
   * RF-8.5. Comprobantes propios del actor autenticado. Lectura sin `Idempotency-Key`.
   */
  router.get(
    '/comprobantes',
    ...autenticados,
    validar({ query: consultaComprobantes }),
    async (req, res) => {
      res.json(await casos.listarComprobantes({
        actor: req.usuario,
        ...req.validado.query,
      }));
    },
  );

  /**
   * RF-8.4. Genera (o devuelve, si ya existe) el comprobante del viaje del pasajero. La
   * pertenencia la verifica M6 a través del puerto `ServicioViajesConsulta`; un no pasajero
   * recibe `403 COMPROBANTE_AJENO`.
   */
  router.post(
    '/comprobantes/viajes/:viajeId',
    ...pasajero,
    validar({ params: parametroViajeDocumentos }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `documentos.comprobante.viaje:${req.usuario.id}:${req.validado.params.viajeId}`,
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: await casos.generarComprobanteViaje({
            actor: req.usuario,
            viajeId: req.validado.params.viajeId,
          }),
        }),
      });
    },
  );

  /**
   * RF-8.3, ADR 13 (decisión 2). Emisión deliberadamente **sin** `Idempotency-Key`: cada
   * llamada emite un token de un solo uso nuevo y un replay no debe devolver la imagen del
   * anterior.
   */
  router.post(
    '/qr/viajes/:viajeId',
    ...pasajero,
    validar({ params: parametroViajeDocumentos }),
    async (req, res) => {
      res.status(201).json(await casos.emitirQr({
        actor: req.usuario,
        viajeId: req.validado.params.viajeId,
      }));
    },
  );

  /**
   * Entrega del PDF del comprobante, sólo a su dueño. Responde `application/pdf` con los
   * bytes guardados; nunca JSON.
   */
  router.get(
    '/comprobantes/:id',
    ...autenticados,
    validar({ params: esquemaUuid }),
    async (req, res) => {
      const resultado = await casos.obtenerComprobante({
        actor: req.usuario,
        comprobanteId: req.validado.params.id,
      });
      res.type('application/pdf');
      res.send(resultado.pdfBytes);
    },
  );

  return router;
}
