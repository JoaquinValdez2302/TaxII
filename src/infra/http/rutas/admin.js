import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaListarConductoresAdministracion,
  esquemaListarVehiculosAdministracion,
} from './esquemasConductores.js';
import {
  esquemaAltaDeUsuario,
  esquemaListarUsuariosAdministracion,
} from './esquemasAdmin.js';

/**
 * Rutas de administración. La autorización se aplica acá y también en el dominio
 * (`exigirAdministrador` / `SOLO_ADMINISTRADOR`); los listados de sólo lectura no crean
 * recursos ni efectos externos, por lo que no usan `Idempotency-Key`. El alta de cuentas sí
 * la usa, porque crea un recurso: un reintento del cliente no debe dejar dos usuarios.
 */
export function crearRutasAdministracion({
  casosIdentidad,
  casosConductores,
  autenticar,
  ejecutarIdempotente,
}) {
  const router = Router();
  const administrador = [autenticar, autorizar('administrador')];

  router.get('/conductores', ...administrador,
    validar({ query: esquemaListarConductoresAdministracion }),
    async (req, res) => {
      res.json(await casosConductores.listarConductoresAdministracion({
        actor: req.usuario,
        ...req.validado.query,
      }));
    });

  router.get('/vehiculos', ...administrador,
    validar({ query: esquemaListarVehiculosAdministracion }),
    async (req, res) => {
      res.json(await casosConductores.listarVehiculosAdministracion({
        actor: req.usuario,
        ...req.validado.query,
      }));
    });

  router.get('/usuarios', ...administrador,
    validar({ query: esquemaListarUsuariosAdministracion }),
    async (req, res) => {
      res.json(await casosIdentidad.listarUsuariosAdministracion({
        actor: req.usuario,
        ...req.validado.query,
      }));
    });

  router.post('/usuarios', ...administrador,
    validar({ body: esquemaAltaDeUsuario }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `admin.usuarios:${req.usuario.id}`,
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: {
            usuario: await casosIdentidad.altaDeUsuario({
              actor: req.usuario,
              ...req.validado.body,
            }),
          },
        }),
      });
    });

  return router;
}
