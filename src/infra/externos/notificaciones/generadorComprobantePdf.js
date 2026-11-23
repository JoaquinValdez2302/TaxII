import { createHash } from 'node:crypto';

const ALTO_PAGINA = 841.89;
const ANCHO_PAGINA = 595.28;
const MARGEN = 50;
const MAXIMO_LINEAS = 40;
const MAXIMO_CARACTERES = 100;

/**
 * Generador de comprobantes PDF con `pdf-lib` (ADR 13, decisión 4). Produce un PDF de una
 * página, determinista para los mismos datos: título, tipo, fecha, referencia y el resumen
 * aplanado campo por campo. No incluye datos de otros participantes (la vista del viaje no
 * lleva emails) y el código de inicio jamás forma parte de los datos.
 *
 * `generar` nunca lanza: ante datos inválidos devuelve un PDF mínimo que igual informa tipo
 * y referencia. `hash` es el SHA-256 hexadecimal de los bytes, para verificar la copia
 * entregada contra la guardada.
 *
 * `pdf-lib` se importa dinámicamente en el primer `generar`: cargar el paquete cuesta
 * varios segundos y el modo memoria no genera comprobantes al arrancar.
 */
export function crearGeneradorComprobantePdf() {
  let moduloPdf = null;
  const TITULOS = Object.freeze({
    VIAJE: 'Comprobante de viaje',
    PAGO: 'Comprobante de pago',
    REINTEGRO: 'Comprobante de reintegro',
  });

  function fechaDeDatos(datos) {
    const instante = datos?.creadoEn ?? datos?.ocurridoEn ?? datos?.actualizadoEn ?? datos?.fecha;
    const fecha = instante ? new Date(instante) : new Date();
    return Number.isNaN(fecha.getTime()) ? new Date() : fecha;
  }

  function lineasDeDatos(datos) {
    const lineas = [];
    for (const [clave, valor] of Object.entries(datos ?? {})) {
      const texto = typeof valor === 'string' ? valor : JSON.stringify(valor);
      const recortado = texto.length > MAXIMO_CARACTERES
        ? `${texto.slice(0, MAXIMO_CARACTERES - 1)}…`
        : texto;
      lineas.push(`${clave}: ${recortado}`);
      if (lineas.length >= MAXIMO_LINEAS) {
        lineas.push('… (resumen recortado)');
        break;
      }
    }
    return lineas;
  }

  async function construir({ tipo, datos }) {
    moduloPdf ??= await import('pdf-lib');
    const { PDFDocument, StandardFonts } = moduloPdf;
    const documento = await PDFDocument.create();
    const pagina = documento.addPage([ANCHO_PAGINA, ALTO_PAGINA]);
    const fuente = await documento.embedFont(StandardFonts.Helvetica);
    const fecha = fechaDeDatos(datos);

    pagina.drawText('TaxII — Comprobante', { x: MARGEN, y: ALTO_PAGINA - 70, size: 18, font: fuente });
    pagina.drawText(TITULOS[tipo] ?? 'Comprobante', {
      x: MARGEN, y: ALTO_PAGINA - 100, size: 13, font: fuente,
    });
    pagina.drawText(`Fecha: ${fecha.toISOString()}`, {
      x: MARGEN, y: ALTO_PAGINA - 122, size: 10, font: fuente,
    });
    pagina.drawText(`Tipo: ${tipo}`, {
      x: MARGEN, y: ALTO_PAGINA - 138, size: 10, font: fuente,
    });
    if (datos?.id) {
      pagina.drawText(`Referencia: ${datos.id}`, {
        x: MARGEN, y: ALTO_PAGINA - 154, size: 10, font: fuente,
      });
    }

    let y = ALTO_PAGINA - 190;
    pagina.drawText('Resumen', { x: MARGEN, y, size: 11, font: fuente });
    y -= 18;
    for (const linea of lineasDeDatos(datos)) {
      pagina.drawText(linea, { x: MARGEN, y, size: 9, font: fuente });
      y -= 14;
    }

    return Buffer.from(await documento.save());
  }

  async function minimo({ tipo }) {
    moduloPdf ??= await import('pdf-lib');
    const { PDFDocument, StandardFonts } = moduloPdf;
    const documento = await PDFDocument.create();
    const pagina = documento.addPage([ANCHO_PAGINA, ALTO_PAGINA]);
    const fuente = await documento.embedFont(StandardFonts.Helvetica);
    pagina.drawText('TaxII — Comprobante', { x: MARGEN, y: ALTO_PAGINA - 70, size: 18, font: fuente });
    pagina.drawText(TITULOS[tipo] ?? 'Comprobante', {
      x: MARGEN, y: ALTO_PAGINA - 100, size: 13, font: fuente,
    });
    pagina.drawText('No se pudo incluir el detalle de este comprobante.', {
      x: MARGEN, y: ALTO_PAGINA - 130, size: 10, font: fuente,
    });
    return Buffer.from(await documento.save());
  }

  return {
    async generar({ tipo, datos = {} }) {
      let pdf;
      try {
        pdf = await construir({ tipo, datos });
      } catch {
        // Datos que no se pueden dibujar (caracteres fuera del juego de la fuente, valores
        // inesperados): el comprobante no debe fallar el flujo del evento.
        pdf = await minimo({ tipo });
      }
      const hash = createHash('sha256').update(pdf).digest('hex');
      return { pdf, hash };
    },
  };
}
