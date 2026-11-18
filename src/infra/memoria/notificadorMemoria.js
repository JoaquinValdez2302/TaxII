import { logger } from '../observabilidad/logger.js';

export function crearNotificadorMemoria() {
  const enviados = [];

  return {
    async enviar({ email, token }) {
      enviados.push({ email, token, enviadoEn: new Date() });
    },
    ultimoPara(email) {
      return [...enviados].reverse().find((envio) => envio.email === email) ?? null;
    },
    todos() {
      return [...enviados];
    },
    limpiar() {
      enviados.length = 0;
    },
  };
}

export function crearNotificadorLog() {
  return {
    async enviar() {
      logger.info('Notificación de recuperación generada');
    },
  };
}
