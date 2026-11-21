import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import { esquemaCotizacionCrear, parametroCotizacion } from './esquemasTarifas.js';

/**
 * Rutas públicas de M7 (esquema `tarifas`). Sólo el pasajero cotiza y sólo el dueño lee su
 * cotización; la pertenencia se resuelve en el dominio contra el actor autenticado y nunca
 * contra un identificador del cuerpo.
 *
 * La cotización crea un recurso persistido con vencimiento, así que acepta `Idempotency-Key`
 * con alcance por usuario. La lectura es sólo eso y no usa la clave.
 */
export function crearRutasTarifas({ casos, autenticar, ejecutarIdempotente }) {
  const router = Router();
  const pasajero = [autenticar, autorizar('pasajero')];

  router.post(
    '/cotizaciones',
    ...pasajero,
    validar({ body: esquemaCotizacionCrear }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `tarifas.cotizacion:${req.usuario.id}`,
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: await casos.cotizarViaje({
            actor: req.usuario,
            datos: req.validado.body,
          }),
        }),
      });
    },
  );

  router.get(
    '/cotizaciones/:cotizacionId',
    ...pasajero,
    validar({ params: parametroCotizacion }),
    async (req, res) => {
      res.json(await casos.obtenerCotizacion({
        actor: req.usuario,
        cotizacionId: req.validado.params.cotizacionId,
      }));
    },
  );

  return router;
}
