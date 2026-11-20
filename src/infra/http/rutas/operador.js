import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import { esquemaListarViajesOperacion } from './esquemasOperador.js';

/**
 * Rutas del panel de operación. La autorización se aplica acá y también en el dominio
 * (`exigirPersonal`): el rol nunca se delega al frontend. Son listados de sólo lectura que
 * no crean recursos ni disparan efectos externos, por lo que no usan `Idempotency-Key`.
 *
 * `crearRutasOperador` recibe los casos por módulo para que `/operador/solicitudes` sume
 * `casosDespacho` sin renombrar la fábrica ni mover el montaje de `app.js`.
 */
export function crearRutasOperador({ casosViajes, autenticar }) {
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

  return router;
}
