import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaCotizacionCrear, esquemaMetodoPagoActualizar, esquemaMetodoPagoCrear,
  parametroCotizacion, parametroMetodoPago,
} from './esquemasTarifas.js';

/**
 * Rutas públicas de M7 (esquema `tarifas`). Sólo el pasajero cotiza, administra sus medios de
 * pago y lee su propia cotización; la pertenencia se resuelve en el dominio contra el actor
 * autenticado y nunca contra un identificador del cuerpo.
 *
 * La cotización y el alta de un medio de pago crean recursos persistidos, así que aceptan
 * `Idempotency-Key` con alcance por usuario. Las lecturas no la usan. `PATCH` y `DELETE` de un
 * método de pago son idempotentes por el estado del recurso: repetir el cambio no duplica
 * nada y repetir el borrado responde `404` porque la fila ya no está activa.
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

  router.get('/me/metodos-pago', ...pasajero, async (req, res) => {
    res.json(await casos.listarMetodosPago({ actor: req.usuario }));
  });

  router.post(
    '/me/metodos-pago',
    ...pasajero,
    validar({ body: esquemaMetodoPagoCrear }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `tarifas.metodo:${req.usuario.id}`,
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: await casos.registrarMetodoPago({
            actor: req.usuario,
            datos: req.validado.body,
          }),
        }),
      });
    },
  );

  router.patch(
    '/me/metodos-pago/:metodoId',
    ...pasajero,
    validar({
      params: parametroMetodoPago,
      body: esquemaMetodoPagoActualizar,
    }),
    async (req, res) => {
      res.status(200).json(await casos.actualizarMetodoPago({
        actor: req.usuario,
        metodoId: req.validado.params.metodoId,
        datos: req.validado.body,
      }));
    },
  );

  router.delete(
    '/me/metodos-pago/:metodoId',
    ...pasajero,
    validar({ params: parametroMetodoPago }),
    async (req, res) => {
      await casos.eliminarMetodoPago({
        actor: req.usuario,
        metodoId: req.validado.params.metodoId,
      });
      res.status(204).end();
    },
  );

  return router;
}
