import { Router } from 'express';

export function crearRutasSalud({ verificarListo }) {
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

  return router;
}
