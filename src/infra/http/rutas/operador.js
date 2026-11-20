import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaListarSolicitudesOperacion,
  esquemaListarViajesOperacion,
} from './esquemasOperador.js';

/**
 * Rutas del panel de operación. La autorización se aplica acá y también en el dominio
 * (`exigirPersonal`): el rol nunca se delega al frontend. Son listados de sólo lectura que
 * no crean recursos ni disparan efectos externos, por lo que no usan `Idempotency-Key`.
 *
 * Cada listado pertenece a su módulo: `/viajes` lo resuelve M6 y `/solicitudes` lo resuelve
 * M5. La fábrica recibe los casos por módulo para que el montaje de `app.js` siga siendo
 * explícito y ningún router de operación importe repositorios de otro módulo.
 */
export function crearRutasOperador({ casosViajes, casosDespacho, autenticar }) {
  const router = Router();
  const personal = [autenticar, autorizar('operador', 'administrador')];

  router.get('/viajes', ...personal,
    validar({ query: esquemaListarViajesOperacion }),
    async (req, res) => {
      res.json(await casosViajes.listarViajesOperacion({
        actor: req.usuario,
        ...req.validado.query,
      }));
    });

  router.get('/solicitudes', ...personal,
    validar({ query: esquemaListarSolicitudesOperacion }),
    async (req, res) => {
      res.json(await casosDespacho.listarSolicitudesOperacion({
        actor: req.usuario,
        ...req.validado.query,
      }));
    });

  return router;
}
