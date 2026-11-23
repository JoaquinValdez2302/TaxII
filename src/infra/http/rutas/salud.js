import { Router } from 'express';
import { autorizar } from '../middlewares/autorizar.js';
import {
  leerLagEventLoop,
  leerMemoria,
  reiniciarLagEventLoop,
} from '../../observabilidad/eventLoop.js';
import { leerCpuProceso, reiniciarCpuProceso } from '../../observabilidad/cpu.js';

export function crearRutasSalud({ verificarListo, autenticar }) {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.status(200).json({
      estado: 'vivo',
      uptimeSegundos: Math.floor(process.uptime()),
    });
  });

  router.get('/ready', async (_req, res) => {
    try {
      const listo = await verificarListo();
      if (!listo) {
        return res.status(503).json({ estado: 'no_listo' });
      }
      return res.status(200).json({ estado: 'listo' });
    } catch {
      return res.status(503).json({ estado: 'no_listo' });
    }
  });

  /**
   * Métricas del proceso para las mediciones del bloque 7. Queda detrás de autenticación y de
   * rol porque expone memoria y uptime: no es información crítica, pero tampoco hay motivo para
   * regalarle al atacante de la fase cruzada una vista del estado interno del servidor.
   *
   * `/health` sigue siendo público y liviano a propósito: es el endpoint sobre el que se genera
   * la carga, y agregarle este trabajo contaminaría justamente lo que se quiere medir.
   */
  router.get('/metricas', autenticar, autorizar('operador', 'administrador'), (_req, res) => {
    res.status(200).json({
      uptimeSegundos: Math.floor(process.uptime()),
      lagEventLoop: leerLagEventLoop(),
      cpu: leerCpuProceso(),
      memoria: leerMemoria(),
    });
  });

  // Reinicia el histograma entre escenarios: sin esto la segunda corrida arrastra la cola de la
  // primera y las dos mediciones dejan de ser comparables.
  router.post(
    '/metricas/reiniciar',
    autenticar,
    autorizar('operador', 'administrador'),
    (_req, res) => {
      reiniciarLagEventLoop();
      reiniciarCpuProceso();
      res.status(204).end();
    },
  );

  return router;
}
