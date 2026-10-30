import { ErrorDeAutorizacion, ErrorDeValidacion } from '../../errores.js';
import { ROLES } from '../../identidad/Usuario.js';

export function crearListarHistorialViajes({ servicioViajes }) {
  return async function listarHistorialViajes({ actor, limite = 20, cursor }) {
    if (actor.rol !== ROLES.PASAJERO) {
      throw new ErrorDeAutorizacion(
        'USUARIO_NO_ES_CLIENTE',
        'Sólo un pasajero puede consultar su historial de viajes.',
      );
    }

    const limiteNumerico = Number(limite);
    if (!Number.isInteger(limiteNumerico) || limiteNumerico < 1 || limiteNumerico > 50) {
      throw new ErrorDeValidacion(
        'LIMITE_INVALIDO',
        'El límite no es válido.',
        [{ campo: 'limite', mensaje: 'Debe ser un entero entre 1 y 50.' }],
      );
    }

    return servicioViajes.listarHistorialCliente({
      usuarioId: actor.id,
      limite: limiteNumerico,
      cursor,
    });
  };
}
