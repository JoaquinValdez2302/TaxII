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
      console.info(
        JSON.stringify({
          fecha: new Date().toISOString(),
          nivel: 'info',
          mensaje: 'Notificación de recuperación generada',
        }),
      );
    },
  };
}
