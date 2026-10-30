import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaCalificacion,
  esquemaDireccionActualizar,
  esquemaDireccionCrear,
  esquemaHistorialViajes,
  esquemaListarCalificaciones,
  esquemaParametrosCliente,
  esquemaParametrosDireccion,
  esquemaPerfil,
  esquemaPreferencias,
} from './esquemasClientes.js';

export function crearRutasClientes({
  casos,
  autenticar,
  ejecutarIdempotente,
}) {
  const router = Router();
  const comoCliente = [autenticar, autorizar('pasajero')];
  const comoOperador = [autenticar, autorizar('operador', 'administrador')];

  router.get('/me', ...comoCliente, async (req, res) => {
    const resultado = await casos.obtenerPerfil({
      actor: req.usuario,
      usuarioId: req.usuario.id,
    });
    res.status(200).json(resultado);
  });

  router.put(
    '/me',
    ...comoCliente,
    validar({ body: esquemaPerfil }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: 'clientes.perfil',
        operacion: async () => ({
          estadoHttp: 200,
          cuerpo: await casos.crearOActualizarPerfil({
            actor: req.usuario,
            datos: req.validado.body,
          }),
        }),
      });
    },
  );

  router.get('/me/estado-cuenta', ...comoCliente, async (req, res) => {
    const resultado = await casos.obtenerEstadoCuenta({
      actor: req.usuario,
      usuarioId: req.usuario.id,
    });
    res.status(200).json(resultado);
  });

  router.get('/me/direcciones', ...comoCliente, async (req, res) => {
    const resultado = await casos.listarDirecciones({ actor: req.usuario });
    res.status(200).json(resultado);
  });

  router.post(
    '/me/direcciones',
    ...comoCliente,
    validar({ body: esquemaDireccionCrear }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: 'clientes.direccion',
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: await casos.crearDireccion({
            actor: req.usuario,
            datos: req.validado.body,
          }),
        }),
      });
    },
  );

  router.patch(
    '/me/direcciones/:direccionId',
    ...comoCliente,
    validar({
      params: esquemaParametrosDireccion,
      body: esquemaDireccionActualizar,
    }),
    async (req, res) => {
      const resultado = await casos.actualizarDireccion({
        actor: req.usuario,
        direccionId: req.validado.params.direccionId,
        datos: req.validado.body,
      });
      res.status(200).json(resultado);
    },
  );

  router.delete(
    '/me/direcciones/:direccionId',
    ...comoCliente,
    validar({ params: esquemaParametrosDireccion }),
    async (req, res) => {
      await casos.eliminarDireccion({
        actor: req.usuario,
        direccionId: req.validado.params.direccionId,
      });
      res.status(204).end();
    },
  );

  router.get('/me/preferencias', ...comoCliente, async (req, res) => {
    const resultado = await casos.obtenerPreferencias({ actor: req.usuario });
    res.status(200).json(resultado);
  });

  router.put(
    '/me/preferencias',
    ...comoCliente,
    validar({ body: esquemaPreferencias }),
    async (req, res) => {
      const resultado = await casos.actualizarPreferencias({
        actor: req.usuario,
        datos: req.validado.body,
      });
      res.status(200).json(resultado);
    },
  );

  router.get(
    '/me/viajes',
    ...comoCliente,
    validar({ query: esquemaHistorialViajes }),
    async (req, res) => {
      const resultado = await casos.listarHistorialViajes({
        actor: req.usuario,
        limite: req.validado.query.limite,
        cursor: req.validado.query.cursor,
      });
      res.status(200).json(resultado);
    },
  );

  router.get(
    '/me/calificaciones',
    ...comoCliente,
    validar({ query: esquemaListarCalificaciones }),
    async (req, res) => {
      const resultado = await casos.listarCalificaciones({
        actor: req.usuario,
        limite: req.validado.query.limite,
      });
      res.status(200).json(resultado);
    },
  );

  router.post(
    '/me/calificaciones',
    ...comoCliente,
    validar({ body: esquemaCalificacion }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: 'clientes.calificacion',
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: await casos.calificarConductor({
            actor: req.usuario,
            datos: req.validado.body,
          }),
        }),
      });
    },
  );

  router.get(
    '/:usuarioId',
    ...comoOperador,
    validar({ params: esquemaParametrosCliente }),
    async (req, res) => {
      const resultado = await casos.obtenerPerfil({
        actor: req.usuario,
        usuarioId: req.validado.params.usuarioId,
      });
      res.status(200).json(resultado);
    },
  );

  router.get(
    '/:usuarioId/estado-cuenta',
    ...comoOperador,
    validar({ params: esquemaParametrosCliente }),
    async (req, res) => {
      const resultado = await casos.obtenerEstadoCuenta({
        actor: req.usuario,
        usuarioId: req.validado.params.usuarioId,
      });
      res.status(200).json(resultado);
    },
  );

  return router;
}
