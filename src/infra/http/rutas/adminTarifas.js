import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import { validar } from '../middlewares/validar.js';
import { esquemaParametrosTarifarios } from './esquemasTarifas.js';

/**
 * Administración de parámetros tarifarios de M7. Se monta en `/admin` como un router aparte
 * de `admin.js` para no mezclar responsabilidades ni arriesgar conflictos con las rutas
 * existentes.
 *
 * El reemplazo es un efecto persistente y versionado: acepta `Idempotency-Key` con alcance
 * por administrador, de modo que reintentar no crea una segunda versión. La regla de rol se
 * repite en el caso de uso (`reemplazarParametros`).
 */
export function crearRutasAdministracionTarifas({
  casos,
  autenticar,
  ejecutarIdempotente,
}) {
  const router = Router();
  const administrador = [autenticar, autorizar('administrador')];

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

  return router;
}
