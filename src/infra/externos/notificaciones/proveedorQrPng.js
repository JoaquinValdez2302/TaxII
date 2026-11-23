/**
 * Proveedor de QR PNG sobre el paquete `qrcode` (RF-8.3, ADR 13, decisión 2). Codifica el
 * texto —el token opaco de M6— en un data URL y devuelve también los bytes PNG para la
 * entrega por HTTP. El texto nunca se persiste ni se registra. El paquete se importa
 * dinámicamente en el primer uso: el modo memoria no paga su carga al arrancar.
 */
export function crearProveedorQrPng() {
  let moduloQr = null;

  return {
    async generarPng({ texto }) {
      moduloQr ??= await import('qrcode');
      const QRCode = moduloQr.default ?? moduloQr;
      const dataUrl = await QRCode.toDataURL(texto, {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 320,
      });
      const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const png = Buffer.from(base64, 'base64');
      return { png, dataUrl };
    },
  };
}
