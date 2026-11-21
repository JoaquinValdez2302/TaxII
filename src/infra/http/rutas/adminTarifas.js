import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaCrearLiquidacion, esquemaListarLiquidacionesAdministracion,
  esquemaListarOrdenesAdministracion, esquemaParametrosTarifarios, esquemaReintegroOrden,
  parametroLiquidacion, parametroOrdenCobro,
} from './esquemasTarifas.js';

/**
 * Administración de parámetros tarifarios y del historial financiero de M7. Se monta en
 * `/admin` como un router aparte de `admin.js` para no mezclar responsabilidades ni arriesgar
 * conflictos con las rutas existentes.
 *
 * El reemplazo de parámetros y el alta de un reintegro son efectos persistentes: aceptan
 * `Idempotency-Key` con alcance por administrador u operador, de modo que reintentar no crea
 * una segunda versión ni un segundo reintegro. La regla de rol se repite en el caso de uso
 * (`reemplazarParametros`, `listarOrdenesAdministracion`, `reintegrarOrden`).
 */
export function crearRutasAdministracionTarifas({
  casos,
  autenticar,
  ejecutarIdempotente,
}) {
  const router = Router();
  const administrador = [autenticar, autorizar('administrador')];
  const personal = [autenticar, autorizar('operador', 'administrador')];

  router.get('/tarifas/parametros', ...administrador, async (_req, res) => {
    res.json(await casos.obtenerParametros());
  });

  router.put(
    '/tarifas/parametros',
    ...administrador,
    validar({ body: esquemaParametrosTarifarios }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `tarifas.parametros:${req.usuario.id}`,
        operacion: async () => ({
          estadoHttp: 200,
          cuerpo: await casos.reemplazarParametros({
            actor: req.usuario,
            datos: req.validado.body,
          }),
        }),
      });
    },
  );

  /**
   * Historial financiero administrativo (RF-7.7, corte 4b). Operadores y administradores
   * listan todas las órdenes con filtros opcionales y cursor-desplazamiento. Es una lectura:
   * no usa `Idempotency-Key`. La respuesta publica sólo la vista pública de la orden, sin
   * `detalle`, tokens ni PAN.
   */
  router.get(
    '/tarifas/ordenes',
    ...personal,
    validar({ query: esquemaListarOrdenesAdministracion }),
    async (req, res) => {
      res.json(await casos.listarOrdenesAdministracion({
        actor: req.usuario,
        ...req.validado.query,
      }));
    },
  );

  /**
   * Reintegro total o parcial de una orden capturada (RF-7.5, corte 4b). Sólo operadores y
   * administradores. El alcance de idempotencia incluye al actor y la orden para que dos
   * operaciones legítimas sobre órdenes distintas no colisionen; repetir la misma clave con
   * el mismo cuerpo devuelve el resultado guardado con `idempotent-replayed: true` y no
   * registra un segundo evento. Un error libera la clave: el reintegro puede reintentarse.
   */
  router.post(
    '/tarifas/ordenes/:ordenId/reintegros',
    ...personal,
    validar({ params: parametroOrdenCobro, body: esquemaReintegroOrden }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `tarifas.reintegro:${req.usuario.id}:${req.validado.params.ordenId}`,
        operacion: async () => ({
          estadoHttp: 201,
          cuerpo: await casos.reintegrarOrden({
            actor: req.usuario,
            ordenId: req.validado.params.ordenId,
            importe: req.validado.body.importe,
            motivo: req.validado.body.motivo,
          }),
        }),
      });
    },
  );

  /**
   * Historial administrativo de liquidaciones (RF-7.8, corte 5b). Operadores y administradores
   * listan todas las liquidaciones con filtros por conductor, estado y días de alta
   * inclusivos en UTC. Lectura sin `Idempotency-Key`; publica sólo la vista pública, sin
   * `detalle`, tokens ni datos bancarios.
   */
  router.get(
    '/tarifas/liquidaciones',
    ...personal,
    validar({ query: esquemaListarLiquidacionesAdministracion }),
    async (req, res) => {
      res.json(await casos.listarLiquidacionesAdministracion({
        actor: req.usuario,
        ...req.validado.query,
      }));
    },
  );

  /**
   * Alta de una liquidación al conductor (RF-7.8). El conductor, el período y el actor salen
   * del cuerpo y del token; no se aceptan `creadoPor`, estado ni importes. Responde `201`
   * cuando la liquidación se crea y `200` cuando la clave de negocio
   * `(conductor, desde, hasta)` ya existía (`creada: false`, sin recálculo). El alcance de
   * idempotencia es por actor: repetir la misma clave y el mismo cuerpo devuelve la respuesta
   * guardada con `idempotent-replayed: true` y no crea otra liquidación.
   */
  router.post(
    '/tarifas/liquidaciones',
    ...personal,
    validar({ body: esquemaCrearLiquidacion }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance: `tarifas.liquidacion:${req.usuario.id}`,
        operacion: async () => {
          const resultado = await casos.crearLiquidacion({
            actor: req.usuario,
            conductorUsuarioId: req.validado.body.conductorUsuarioId,
            desde: req.validado.body.desde,
            hasta: req.validado.body.hasta,
          });
          return {
            estadoHttp: resultado.creada ? 201 : 200,
            cuerpo: {
              liquidacion: resultado.liquidacion,
              ordenes: resultado.lineas,
              creada: resultado.creada,
            },
          };
        },
      });
    },
  );

  /**
   * Pago **simulado** de una liquidación pendiente (RF-7.8). Escribe
   * `referencia = sim-liq-<liquidacionId>` y pasa el estado a `liquidada`; no hay
   * transferencia ni cuenta bancaria. Es idempotente por el estado del recurso y además por
   * `Idempotency-Key`, con alcance por actor y liquidación. Pagar una ya liquidada devuelve la
   * misma fila sin reescribir la referencia ni la fecha originales.
   */
  router.post(
    '/tarifas/liquidaciones/:liquidacionId/pago',
    ...personal,
    validar({ params: parametroLiquidacion }),
    async (req, res) => {
      await ejecutarIdempotente(req, res, {
        alcance:
          `tarifas.liquidacion-pago:${req.usuario.id}:${req.validado.params.liquidacionId}`,
        operacion: async () => ({
          estadoHttp: 200,
          cuerpo: await casos.liquidarLiquidacion({
            actor: req.usuario,
            liquidacionId: req.validado.params.liquidacionId,
          }),
        }),
      });
    },
  );

  return router;
}
