import { ErrorDeValidacion } from '../../dominio/errores.js';

/**
 * Pasarela de pagos **simulada** de M7 (ADR 11, decisión 8 y adenda de pagos).
 *
 * No hay red, no se usa una pasarela real y nunca se recibe un PAN: el método de pago sólo
 * expone la referencia tokenizada que produjo el tokenizador. Las referencias son
 * deterministas por orden (`sim-aut-<ordenId>` y `sim-cap-<ordenId>`), así que repetir la
 * autorización o la captura de la misma orden devuelve exactamente el mismo valor: esa es la
 * idempotencia de negocio que exige RF-7.6.
 *
 * El método con referencia `sim-rechazo-0000` fuerza un rechazo por fondos insuficientes.
 * El rechazo **no se memoriza**: el pagador puede reintentar la misma orden con otro método,
 * y la idempotencia del rechazo la resuelve el historial financiero con su referencia
 * determinista. La pasarela no registra tokens, referencias ni datos del método en logs.
 */
const REFERENCIA_RECHAZO = 'sim-rechazo-0000';

function ordenValida(orden) {
  if (typeof orden?.id !== 'string' || orden.id.trim().length === 0) {
    throw new ErrorDeValidacion(
      'PAGO_INVALIDO',
      'La orden de cobro no es válida.',
      [{ campo: 'orden.id', mensaje: 'Debe indicar la orden que se va a cobrar.' }],
    );
  }
  return orden;
}

export function crearPasarelaPagosSimulada() {
  return {
    /**
     * Autoriza el importe de la orden. La referencia del método es lo único que decide el
     * resultado; el token original y el PAN nunca llegan acá.
     */
    async autorizar({ orden, metodo } = {}) {
      const cobro = ordenValida(orden);
      const referenciaMetodo = metodo?.token ?? metodo?.referencia ?? null;

      if (referenciaMetodo === REFERENCIA_RECHAZO) {
        return { estado: 'rechazada', motivo: 'FONDOS_INSUFICIENTES' };
      }
      return { estado: 'autorizada', referencia: `sim-aut-${cobro.id}` };
    },

    /**
     * Captura una autorización aprobada. La referencia es determinista por orden, de modo que
     * un reintento después de una caída no puede producir dos capturas distintas (RF-7.6).
     */
    async capturar({ orden, autorizacion } = {}) {
      const cobro = ordenValida(orden);
      if (autorizacion?.estado !== 'autorizada') {
        return { estado: 'rechazada', motivo: 'SIN_AUTORIZACION' };
      }
      return { estado: 'capturada', referencia: `sim-cap-${cobro.id}` };
    },
  };
}
