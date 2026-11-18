import { randomUUID } from 'node:crypto';
import { trace } from '@opentelemetry/api';
import { almacenContexto } from '../../observabilidad/contexto.js';
import { logger } from '../../observabilidad/logger.js';

const REGEX_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export function requestId(req, res, next) {
  const recibido = req.get('x-request-id');
  const identificador =
    typeof recibido === 'string' && REGEX_REQUEST_ID.test(recibido) ? recibido : randomUUID();

  almacenContexto.run({ requestId: identificador }, () => {
    res.setHeader('x-request-id', identificador);
    trace.getActiveSpan()?.setAttribute('taxii.request_id', identificador);
    const inicio = Date.now();
    const ruta = req.originalUrl.split('?')[0];

    res.on('finish', () => {
      logger.info('solicitud completada', {
        metodo: req.method,
        ruta,
        estado: res.statusCode,
        duracionMs: Date.now() - inicio,
      });
    });

    next();
  });
}
