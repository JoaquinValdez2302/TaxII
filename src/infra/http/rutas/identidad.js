import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaCambiarEstado,
  esquemaConfirmarRecuperacion,
  esquemaCuerpoVacio,
  esquemaLogin,
  esquemaParametrosUsuario,
  esquemaRecuperacion,
  esquemaRefresco,
  esquemaRegistro,
  esquemaRevocar,
} from './esquemasIdentidad.js';

export function crearRutasIdentidad({
  casos,
  autenticar,
  limitadorLogin,
  ejecutarIdempotente,
}) {
  const router = Router();

  router.post('/registro', validar({ body: esquemaRegistro }), async (req, res) => {
    await ejecutarIdempotente(req, res, {
      alcance: 'auth.registro',
      operacion: async () => ({
        estadoHttp: 201,
        cuerpo: { usuario: await casos.registrarUsuario(req.validado.body) },
      }),
    });
  });

  router.post(
    '/login',
    limitadorLogin,
    validar({ body: esquemaLogin }),
    async (req, res) => {
      const resultado = await casos.autenticar(req.validado.body);
      res.status(200).json(resultado);
    },
  );

  router.post('/refresh', validar({ body: esquemaRefresco }), async (req, res) => {
    const resultado = await casos.renovarSesion(req.validado.body);
    res.status(200).json(resultado);
  });

  router.post(
    '/logout',
    autenticar,
    validar({ body: esquemaCuerpoVacio }),
    async (req, res) => {
      await casos.cerrarSesion({ sesionId: req.autenticacion.sesionId });
      res.status(204).end();
    },
  );

  router.post(
    '/recuperacion',
    limitadorLogin,
    validar({ body: esquemaRecuperacion }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: 'auth.recuperacion',
        operacion: async () => {
          const resultado = await casos.solicitarRecuperacion(req.validado.body);
          return { estadoHttp: 202, cuerpo: resultado };
        },
      });
    },
  );

  router.post(
    '/recuperacion/confirmar',
    validar({ body: esquemaConfirmarRecuperacion }),
    async (req, res) => {
      const resultado = await casos.confirmarRecuperacion(req.validado.body);
      res.status(200).json(resultado);
    },
  );

  router.get('/me', autenticar, async (req, res) => {
    const usuario = await casos.obtenerUsuario({
      actor: req.usuario,
      usuarioId: req.autenticacion.usuarioId,
    });
    res.status(200).json({ usuario });
  });

  router.post(
    '/revocar',
    autenticar,
    validar({ body: esquemaRevocar }),
    async (req, res) => {
      const resultado = await casos.revocarSesiones({
        actor: req.usuario,
        usuarioId: req.validado.body.usuarioId,
      });
      res.status(200).json(resultado);
    },
  );

  router.get(
    '/usuarios/:id',
    autenticar,
    validar({ params: esquemaParametrosUsuario }),
    async (req, res) => {
      const usuario = await casos.obtenerUsuario({
        actor: req.usuario,
        usuarioId: req.validado.params.id,
      });
      res.status(200).json({ usuario });
    },
  );

  router.patch(
    '/usuarios/:id/estado',
    autenticar,
    autorizar('administrador'),
    validar({ params: esquemaParametrosUsuario, body: esquemaCambiarEstado }),
    async (req, res) => {
      const usuario = await casos.cambiarEstadoUsuario({
        actor: req.usuario,
        usuarioId: req.validado.params.id,
        estado: req.validado.body.estado,
      });
      res.status(200).json({ usuario });
    },
  );

  return router;
}
