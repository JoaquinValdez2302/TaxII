/**
 * Notificador de canal de producción para este corte (ADR 13, decisión 3): las integraciones
 * con proveedores reales quedan fuera del incremento, así que el adaptador "log" registra el
 * envío y siempre responde éxito. Registra sólo `tipo` y `usuarioId`: nunca asunto, cuerpo,
 * email, teléfono ni otros datos personales.
 */
export function crearNotificadorLog({ logger }) {
  return {
    async enviar({ destinatario, tipo }) {
      logger.info('notificación entregada', {
        tipo,
        usuarioId: destinatario?.usuarioId ?? null,
      });
      return { exito: true };
    },
  };
}
