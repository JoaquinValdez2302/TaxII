import { createHash } from 'node:crypto';
import { ErrorDeValidacion } from '../../dominio/errores.js';

export function crearEjecutorIdempotente({ servicioIdempotencia }) {
  return async function ejecutarIdempotente(req, res, { alcance, operacion }) {
    const clave = req.get('idempotency-key');

    if (!clave) {
      const resultado = await operacion();
      return res.status(resultado.estadoHttp).json(resultado.cuerpo);
    }

    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(clave)) {
      throw new ErrorDeValidacion(
        'CLAVE_IDEMPOTENCIA_INVALIDA',
        'El encabezado Idempotency-Key es inválido.',
      );
    }

    const huella = createHash('sha256')
      .update(JSON.stringify(req.body ?? {}))
      .digest('hex');

    const resultado = await servicioIdempotencia.ejecutar({
      alcance,
      clave,
      huella,
      operacion,
    });

    if (resultado.reutilizada) {
      res.setHeader('idempotent-replayed', 'true');
    }

    return res.status(resultado.estadoHttp).json(resultado.cuerpo);
  };
}
