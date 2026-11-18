import { createHash } from 'node:crypto';
import { context, trace } from '@opentelemetry/api';
import { ErrorDeValidacion } from '../../dominio/errores.js';
import { registrarIdempotencia } from '../observabilidad/metricas.js';
import { marcarErrorEnSpan } from '../observabilidad/spanErrores.js';

export function crearEjecutorIdempotente({ servicioIdempotencia }) {
  return async function ejecutarIdempotente(req, res, { alcance, operacion }) {
    const clave = req.get('idempotency-key');

    if (!clave) {
      const resultado = await operacion();
      return res.status(resultado.estadoHttp).json(resultado.cuerpo);
    }

    const span = trace.getTracer('taxii').startSpan('taxii.idempotency.execute', {
      attributes: {
        'taxii.idempotency.operation': String(alcance).split(':')[0],
      },
    });
    const ejecutar = async () => {
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(clave)) {
        const error = new ErrorDeValidacion(
          'CLAVE_IDEMPOTENCIA_INVALIDA',
          'El encabezado Idempotency-Key es inválido.',
        );
        registrarIdempotencia('clave_invalida');
        marcarErrorEnSpan(span, error, { esperado: true });
        throw error;
      }

      const huella = createHash('sha256')
        .update(JSON.stringify(req.body ?? {}))
        .digest('hex');

      try {
        const resultado = await servicioIdempotencia.ejecutar({
          alcance,
          clave,
          huella,
          operacion,
        });

        if (resultado.reutilizada) {
          res.setHeader('idempotent-replayed', 'true');
          span.setAttribute('taxii.idempotency.replayed', true);
          registrarIdempotencia('reutilizada');
        } else {
          registrarIdempotencia('ejecutada');
        }

        return res.status(resultado.estadoHttp).json(resultado.cuerpo);
      } catch (error) {
        const conflicto = ['CLAVE_IDEMPOTENCIA_REUTILIZADA', 'OPERACION_EN_PROCESO']
          .includes(error?.codigo);
        registrarIdempotencia(conflicto ? 'conflicto' : 'error');
        marcarErrorEnSpan(span, error, { esperado: Boolean(error?.esErrorDeDominio) });
        throw error;
      }
    };

    try {
      return await context.with(trace.setSpan(context.active(), span), ejecutar);
    } finally {
      span.end();
    }
  };
}
