import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  consultaTickets, esquemaAbrirTicket, esquemaCambiarEstadoTicket, esquemaUuid,
} from './esquemasNotificaciones.js';

/**
 * Soporte (M8, RF-8.7, ADR 13, decisión 5). Un pasajero o un chofer abre y consulta sus
 * propios tickets; el personal de operación lista todos y mueve el estado con la máquina de
 * transiciones del dominio (`atender`, `resolver`, `cerrar`, `reabrir`). Un ticket ajeno
 * responde `403 TICKET_AJENO`, uno inexistente `404 TICKET_NO_ENCONTRADO` y una transición
 * que el estado no admite `409 TRANSICION_TICKET_NO_PERMITIDA`.
 *
 * Abrir un ticket y mover su estado son efectos persistidos: aceptan `Idempotency-Key`. El
 * alcance de la apertura incluye la referencia para que dos tickets distintos del mismo
 * usuario no colisionen; el del cambio de estado incluye la transición, porque `atender` y
 * `resolver` sobre el mismo ticket son intenciones distintas.
 */
export function crearRutasTickets({ casos, autenticar, ejecutarIdempotente }) {
  const router = Router();
  const autenticados = [
    autenticar,
    autorizar('pasajero', 'chofer', 'operador', 'administrador'),
  ];
  const personal = [autenticar, autorizar('operador', 'administrador')];

  router.get(
    '/',
    ...autenticados,
    validar({ query: consultaTickets }),
    async (req, res) => {
      res.json(await casos.listarTickets({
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
      res.json(await casos.obtenerTicket({
        actor: req.usuario,
        ticketId: req.validado.params.id,
      }));
    },
  );

  router.post(
    '/',
    ...autenticados,
    validar({ body: esquemaAbrirTicket }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `tickets.abrir:${req.usuario.id}:${req.validado.body.referenciaTipo}:` +
          `${req.validado.body.referenciaId ?? 'general'}`,
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: await casos.abrirTicket({
            actor: req.usuario,
            ...req.validado.body,
          }),
        }),
      });
    },
  );

  router.patch(
    '/:id/estado',
    ...personal,
    validar({ params: esquemaUuid, body: esquemaCambiarEstadoTicket }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `tickets.estado:${req.usuario.id}:${req.validado.params.id}:` +
          `${req.validado.body.transicion}`,
        operacion: async () => ({
          estadoHttp: 200,
          cuerpo: await casos.cambiarEstadoTicket({
            actor: req.usuario,
            ticketId: req.validado.params.id,
            transicion: req.validado.body.transicion,
            asignadoAUsuarioId: req.validado.body.asignadoAUsuarioId,
          }),
        }),
      });
    },
  );

  return router;
}
