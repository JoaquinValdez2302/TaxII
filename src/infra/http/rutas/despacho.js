import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaCancelacion, esquemaEstimacion, esquemaRespuestaOferta, esquemaSolicitud,
  esquemaSolicitudDesdeReserva, parametroCliente, parametroOferta, parametroSolicitud,
} from './esquemasDespacho.js';

export function crearRutasDespacho({ casos, autenticar, ejecutarIdempotente }) {
  const router = Router();
  const cliente = [autenticar, autorizar('pasajero')];
  const conductor = [autenticar, autorizar('chofer')];
  const personal = [autenticar, autorizar('operador', 'administrador')];
  const participante = [autenticar, autorizar('pasajero', 'chofer', 'operador', 'administrador')];

  function mutar(alcance, estadoHttp, ejecutar) {
    return async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `${alcance}:${req.usuario.id}:${req.params.solicitudId ?? req.params.ofertaId ?? ''}`,
        operacion: async () => ({
          estadoHttp,
          cuerpo: await ejecutar(req),
        }),
      });
    };
  }

  router.post('/estimaciones', autenticar, validar({ body: esquemaEstimacion }),
    async (req, res) => {
      res.json(await casos.estimar({ actor: req.usuario, datos: req.validado.body }));
    });

  router.post('/solicitudes', ...cliente, validar({ body: esquemaSolicitud }),
    mutar('despacho.solicitud.crear', 201, (req) => casos.crearSolicitud({
      actor: req.usuario, datos: req.validado.body,
    })));

  router.post('/solicitudes/desde-reserva', ...personal,
    validar({ body: esquemaSolicitudDesdeReserva }),
    mutar('despacho.solicitud.reserva', 201, (req) => casos.crearSolicitudDesdeReserva({
      actor: req.usuario, datos: req.validado.body,
    })));

  router.get('/solicitudes/me', ...cliente, async (req, res) => {
    res.json(await casos.listarSolicitudesDeCliente({ actor: req.usuario }));
  });

  router.get('/ofertas/me', ...conductor, async (req, res) => {
    res.json(await casos.listarOfertasDeConductor({ actor: req.usuario }));
  });

  router.post('/ofertas/:ofertaId/respuesta', ...conductor,
    validar({ params: parametroOferta, body: esquemaRespuestaOferta }),
    mutar('despacho.oferta.respuesta', 200, (req) => casos.responderOferta({
      actor: req.usuario, ofertaId: req.validado.params.ofertaId, datos: req.validado.body,
    })));

  router.get('/clientes/:usuarioId/solicitudes', ...personal,
    validar({ params: parametroCliente }),
    async (req, res) => {
      res.json(await casos.listarSolicitudesDeCliente({
        actor: req.usuario, usuarioId: req.validado.params.usuarioId,
      }));
    });

  router.post('/solicitudes/:solicitudId/cancelacion', ...participante,
    validar({ params: parametroSolicitud, body: esquemaCancelacion }),
    mutar('despacho.solicitud.cancelar', 200, (req) => casos.cancelarSolicitud({
      actor: req.usuario, solicitudId: req.validado.params.solicitudId, datos: req.validado.body,
    })));

  router.post('/solicitudes/:solicitudId/ofertas', ...personal,
    validar({ params: parametroSolicitud }),
    mutar('despacho.solicitud.reofertar', 200, (req) => casos.reintentarBusqueda({
      actor: req.usuario, solicitudId: req.validado.params.solicitudId,
    })));

  router.get('/solicitudes/:solicitudId/eventos', ...participante,
    validar({ params: parametroSolicitud }), async (req, res) => {
      res.json(await casos.listarEventos({
        actor: req.usuario, solicitudId: req.validado.params.solicitudId,
      }));
    });

  router.get('/solicitudes/:solicitudId', ...participante,
    validar({ params: parametroSolicitud }), async (req, res) => {
      res.json(await casos.obtenerSolicitud({
        actor: req.usuario, solicitudId: req.validado.params.solicitudId,
      }));
    });

  return router;
}
