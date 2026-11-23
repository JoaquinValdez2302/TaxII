import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  consultaNotificaciones, esquemaCuerpoVacio, esquemaUuid,
} from './esquemasNotificaciones.js';

/**
 * Notificaciones del usuario autenticado (M8, ADR 13, decisión 3). La pertenencia se resuelve
 * en el dominio contra el actor del token: cada notificación es del destinatario y un intento
 * de leer o reenviar una ajena responde `403 NOTIFICACION_AJENA` o `404 NOTIFICACION_NO_ENCONTRADA`.
 *
 * `reenviar` crea un intento de envío nuevo sobre una notificación `fallida`, así que acepta
 * `Idempotency-Key` con alcance por destinatario y notificación; repetir la misma clave con el
 * mismo cuerpo devuelve la respuesta guardada con `idempotent-replayed: true` y no registra un
 * segundo intento. Las lecturas no la usan.
 */
export function crearRutasNotificaciones({ casos, autenticar, ejecutarIdempotente }) {
  const router = Router();
  const autenticados = [
    autenticar,
    autorizar('pasajero', 'chofer', 'operador', 'administrador'),
  ];

  router.get(
    '/',
    ...autenticados,
    validar({ query: consultaNotificaciones }),
    async (req, res) => {
      res.json(await casos.listarNotificaciones({
        actor: req.usuario,
        ...req.validado.query,
      }));
    },
  );

  router.get(
    '/:id',
    ...autenticados,
    validar({ params: esquemaUuid }),
    async (req, res) => {
      res.json(await casos.obtenerNotificacion({
        actor: req.usuario,
        id: req.validado.params.id,
      }));
    },
  );

  /**
   * Seguimiento de entregas (RF-8.6): los intentos de una notificación, con la misma
   * autorización que la notificación dueña. Lectura sin `Idempotency-Key`.
   */
  router.get(
    '/:id/intentos',
    ...autenticados,
    validar({ params: esquemaUuid }),
    async (req, res) => {
      res.json(await casos.listarIntentos({
        actor: req.usuario,
        notificacionId: req.validado.params.id,
      }));
    },
  );

  router.post(
    '/:id/reenviar',
    ...autenticados,
    validar({ params: esquemaUuid, body: esquemaCuerpoVacio }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `notificaciones.reenviar:${req.usuario.id}:${req.validado.params.id}`,
        operacion: async () => ({
          estadoHttp: 200,
          cuerpo: await casos.reenviarNotificacion({
            actor: req.usuario,
            notificacionId: req.validado.params.id,
          }),
        }),
      });
    },
  );

  return router;
}
