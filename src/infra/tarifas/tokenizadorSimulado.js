import { ErrorDeValidacion } from '../../dominio/errores.js';

/**
 * Tokens de prueba de la pasarela simulada (RF-7.2, ADR 11). La tabla es deliberadamente
 * cerrada: no hay pasarela real ni llamada de red, y un token desconocido se rechaza.
 *
 * `referencia` es lo único que se persiste. El token original es opaco: no se registra en
 * logs, no se guarda en la base y no se devuelve por HTTP.
 */
const TOKENS = Object.freeze({
  tok_visa_4242: Object.freeze({
    marca: 'visa',
    ultimos4: '4242',
    referencia: 'sim-visa-4242',
  }),
  tok_mastercard_5555: Object.freeze({
    marca: 'mastercard',
    ultimos4: '5555',
    referencia: 'sim-mastercard-5555',
  }),
  // Válido como medio de pago; los cobros con este token se rechazarán en un corte posterior.
  tok_rechazo_0000: Object.freeze({
    marca: 'simulada',
    ultimos4: '0000',
    referencia: 'sim-rechazo-0000',
  }),
});

export function crearTokenizadorSimulado() {
  return {
    async tokenizar({ token }) {
      // `Object.hasOwn` evita que `__proto__` o `constructor` resuelvan por la cadena de
      // prototipos y se acepten como si fueran tokens de la tabla.
      if (typeof token !== 'string' || !Object.hasOwn(TOKENS, token)) {
        throw new ErrorDeValidacion(
          'METODO_PAGO_INVALIDO',
          'El token de pago no es válido.',
        );
      }

      return { ...TOKENS[token] };
    },
  };
}
