import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaCotizacionCrear, esquemaListarLiquidacionesPropias, esquemaListarPagos,
  esquemaMetodoPagoActualizar, esquemaMetodoPagoCrear, esquemaPagoOrden,
  parametroCotizacion, parametroLiquidacion, parametroMetodoPago, parametroOrdenCobro,
  parametroViajeTarifas,
} from './esquemasTarifas.js';

/**
 * Rutas públicas de M7 (esquema `tarifas`). Sólo el pasajero cotiza, administra sus medios de
 * pago, paga sus órdenes y lee su historial; la pertenencia se resuelve en el dominio contra
 * el actor autenticado y nunca contra un identificador del cuerpo.
 *
 * Las cotizaciones, los medios de pago y el pago de una orden crean efectos persistidos, así
 * que aceptan `Idempotency-Key` con alcance por usuario (el pago, además, por orden). Las
 * lecturas no la usan. `PATCH` y `DELETE` de un método de pago son idempotentes por el estado
 * del recurso: repetir el cambio no duplica nada y repetir el borrado responde `404` porque la
 * fila ya no está activa.
 *
 * Las órdenes de un viaje y el detalle de una orden también son lecturas: el pagador, el
 * conductor del viaje y el personal de operación pueden consultarlas, y el dominio decide el
 * `403`/`404` para el resto. El conductor consulta sus liquidaciones con
 * `GET /tarifas/me/liquidaciones` y el detalle con `GET /tarifas/liquidaciones/{liquidacionId}`;
 * el alta y el pago simulados son administrativos y viven en `/admin`.
 */
export function crearRutasTarifas({ casos, autenticar, ejecutarIdempotente }) {
  const router = Router();
  const pasajero = [autenticar, autorizar('pasajero')];
  const autenticados = [
    autenticar,
    autorizar('pasajero', 'chofer', 'operador', 'administrador'),
  ];
  const chofer = [autenticar, autorizar('chofer')];
  const choferYPersonal = [autenticar, autorizar('chofer', 'operador', 'administrador')];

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

  /**
   * Órdenes de cobro del viaje (RF-7.3 / RF-7.7 parcial). El dominio autoriza al pagador, al
   * conductor del viaje y al personal; otro pasajero recibe `403 ORDEN_AJENA` y un viaje sin
   * órdenes `404 ORDEN_NO_ENCONTRADA`. Es una lectura y no usa `Idempotency-Key`.
   */
  router.get(
    '/viajes/:viajeId',
    ...autenticados,
    validar({ params: parametroViajeTarifas }),
    async (req, res) => {
      res.json(await casos.listarOrdenesDeViaje({
        actor: req.usuario,
        viajeId: req.validado.params.viajeId,
      }));
    },
  );

  /**
   * Historial de pagos del pasajero autenticado (RF-7.7 parcial). Sólo sus órdenes; el rango
   * del límite y el cursor se validan en el dominio. Lectura sin `Idempotency-Key`.
   */
  router.get(
    '/me/pagos',
    ...pasajero,
    validar({ query: esquemaListarPagos }),
    async (req, res) => {
      res.json(await casos.listarPagosDeUsuario({
        actor: req.usuario,
        ...req.validado.query,
      }));
    },
  );

  /**
   * Detalle de una orden con su historial de operaciones. Pagador, conductor del viaje o
   * personal; el resto recibe `403 ORDEN_AJENA`. Nunca devuelve `datos` ni `actorUsuarioId`
   * de las operaciones. Lectura sin `Idempotency-Key`.
   */
  router.get(
    '/ordenes/:ordenId',
    ...autenticados,
    validar({ params: parametroOrdenCobro }),
    async (req, res) => {
      res.json(await casos.obtenerOrden({
        actor: req.usuario,
        ordenId: req.validado.params.ordenId,
      }));
    },
  );

  /**
   * Reintento de cobro de una orden pendiente (RF-7.3 y RF-7.6). Sólo el pagador y sólo rol
   * `pasajero`. El alcance de idempotencia incluye la orden para que dos pagos distintos del
   * mismo pasajero no colisionen; repetir la misma clave con el mismo cuerpo devuelve el
   * resultado guardado con `idempotent-replayed: true`. Un rechazo responde
   * `402 PAGO_RECHAZADO` y libera la clave para permitir el reintento.
   */
  router.post(
    '/me/ordenes/:ordenId/pago',
    ...pasajero,
    validar({ params: parametroOrdenCobro, body: esquemaPagoOrden }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `tarifas.pago:${req.usuario.id}:${req.validado.params.ordenId}`,
        operacion: async () => ({
          estadoHttp: 200,
          cuerpo: await casos.pagarOrden({
            actor: req.usuario,
            ordenId: req.validado.params.ordenId,
            metodoPagoId: req.validado.body.metodoPagoId,
          }),
        }),
      });
    },
  );

  /**
   * Liquidaciones propias (RF-7.8, corte 5b). Sólo rol `chofer`; el conductor se toma del
   * actor, nunca de la query. Orden estable `desde DESC, creadoEn DESC, id DESC` con
   * cursor-desplazamiento y `total` de todas sus liquidaciones. Es una lectura: no usa
   * `Idempotency-Key`.
   */
  router.get(
    '/me/liquidaciones',
    ...chofer,
    validar({ query: esquemaListarLiquidacionesPropias }),
    async (req, res) => {
      res.json(await casos.listarLiquidacionesDeConductor({
        actor: req.usuario,
        ...req.validado.query,
      }));
    },
  );

  /**
   * Detalle de una liquidación con sus líneas públicas en `ordenes` (RF-7.8). El conductor
   * dueño y el personal de operación pueden leerla; otro conductor recibe
   * `403 LIQUIDACION_AJENA` y una liquidación inexistente `404 LIQUIDACION_NO_ENCONTRADA`.
   * No publica `reintegradoCentavos`, tokens, PAN ni `detalle`. Lectura sin `Idempotency-Key`.
   */
  router.get(
    '/liquidaciones/:liquidacionId',
    ...choferYPersonal,
    validar({ params: parametroLiquidacion }),
    async (req, res) => {
      res.json(await casos.obtenerLiquidacion({
        actor: req.usuario,
        liquidacionId: req.validado.params.liquidacionId,
      }));
    },
  );

  return router;
}
