import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import {
  esquemaListarOrdenesAdministracion, esquemaParametrosTarifarios, esquemaReintegroOrden,
  parametroOrdenCobro,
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

  return router;
}
