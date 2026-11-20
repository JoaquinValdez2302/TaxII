import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaListarConductoresAdministracion,
  esquemaListarVehiculosAdministracion,
} from './esquemasConductores.js';
import { esquemaListarUsuariosAdministracion } from './esquemasAdmin.js';

/**
 * Rutas de administración. La autorización se aplica acá y también en el dominio
 * (`exigirAdministrador` / `SOLO_ADMINISTRADOR`); un listado de sólo lectura no crea
 * recursos ni efectos externos, por lo que no usa `Idempotency-Key`.
 */
export function crearRutasAdministracion({ casosIdentidad, casosConductores, autenticar }) {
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

  return router;
}
