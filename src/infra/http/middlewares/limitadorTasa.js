import { ErrorDeTasa } from '../../../dominio/errores.js';
import { registrarRateLimit } from '../../observabilidad/metricas.js';

export function crearLimitadorTasa({ maximo, ventanaMs, reloj = () => Date.now() }) {
  const registros = new Map();

  function limpiar(ahora) {
    if (registros.size < 5_000) {
      return;
    }
    for (const [clave, registro] of registros) {
      if (registro.reinicioEn <= ahora) {
        registros.delete(clave);
      }
    }
  }

  return function limitar(req, res, next) {
    const ahora = reloj();
    const clave = `${req.ip}:${req.baseUrl}${req.path}`;
    let registro = registros.get(clave);

    if (!registro || registro.reinicioEn <= ahora) {
      registro = { cantidad: 0, reinicioEn: ahora + ventanaMs };
      registros.set(clave, registro);
    }

    registro.cantidad += 1;
    limpiar(ahora);

    const restantes = Math.max(0, maximo - registro.cantidad);
    res.setHeader('x-ratelimit-limit', String(maximo));
    res.setHeader('x-ratelimit-remaining', String(restantes));
    res.setHeader('x-ratelimit-reset', String(Math.ceil(registro.reinicioEn / 1000)));

    if (registro.cantidad > maximo) {
      registrarRateLimit(`${req.baseUrl}${req.path}`);
      const segundos = Math.max(1, Math.ceil((registro.reinicioEn - ahora) / 1000));
      res.setHeader('retry-after', String(segundos));
      return next(
        new ErrorDeTasa(undefined, { reintentarEnSegundos: segundos }),
      );
    }

    next();
  };
}
