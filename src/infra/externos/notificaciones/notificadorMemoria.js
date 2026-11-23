/**
 * Notificador de canal en memoria (ADR 13, decisión 3): simulado y determinista, sin red.
 * Registra cada envío para que las pruebas puedan inspeccionarlo y puede forzarse a fallar
 * por tipo de notificación con `forzarFallo({ tipo })`.
 *
 * `enviar` jamás lanza: un fallo vuelve como `{ exito: false, errorCodigo }`.
 */
export function crearNotificadorMemoria() {
  const registros = [];
  const fallosForzados = new Set();

  return {
    async enviar({ destinatario, canal, tipo, asunto, cuerpo, referencia }) {
      const falla = fallosForzados.has(tipo);
      const registro = {
        destinatario,
        canal,
        tipo,
        asunto,
        cuerpo,
        referencia,
        resultado: falla ? 'fallido' : 'enviado',
        errorCodigo: falla ? 'ENVIO_FALLIDO_SIMULADO' : null,
        creadoEn: new Date(),
      };
      registros.push(registro);
      return falla
        ? { exito: false, errorCodigo: 'ENVIO_FALLIDO_SIMULADO' }
        : { exito: true };
    },

    forzarFallo({ tipo }) {
      fallosForzados.add(tipo);
    },

    quitarFallo({ tipo }) {
      fallosForzados.delete(tipo);
    },

    ultimosPara(usuarioId) {
      return registros
        .filter((registro) => registro.destinatario.usuarioId === usuarioId)
        .slice(-20)
        .map((registro) => ({ ...registro, destinatario: { ...registro.destinatario } }));
    },

    todos() {
      return registros.map((registro) => ({
        ...registro,
        destinatario: { ...registro.destinatario },
      }));
    },

    limpiar() {
      registros.length = 0;
    },
  };
}
