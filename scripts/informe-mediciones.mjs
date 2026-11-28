#!/usr/bin/env node
/**
 * Regenera las secciones de resultados de `docs/mediciones.md` a partir de los JSON crudos
 * que deja `scripts/carga.mjs`.
 *
 * La hipótesis, el entorno, el comando y la conclusión son prosa escrita a mano y no se tocan:
 * este script sólo reemplaza lo que hay entre los marcadores TABLAS, que es lo mecánico y lo
 * único que se puede equivocar al copiar. Así el informe nunca queda desincronizado de los datos.
 *
 *   node scripts/informe-mediciones.mjs
 */
import { readFile, writeFile } from 'node:fs/promises';

const DATOS = new URL('../docs/mediciones/datos/', import.meta.url);
const INFORME = new URL('../docs/mediciones.md', import.meta.url);
const INICIO = '<!-- TABLAS:INICIO -->';
const FIN = '<!-- TABLAS:FIN -->';

const ESCENARIOS = [
  { archivo: 'ingenua.json', titulo: 'Versión ingenua', clave: 'ingenua' },
  { archivo: 'lotes.json', titulo: 'Versión final (lotes)', clave: 'lotes' },
];

/** Las filas del informe: etiqueta, de dónde sale el número y con cuántos decimales. */
const FILAS = [
  ['Solicitudes disparadas', (r) => r.muestras.disparadas, 0, ''],
  ['Asignadas', (r) => r.asignacion.n, 0, ''],
  ['Sin resolver al cerrar la ventana', (r) => r.muestras.sinResolver, 0, ''],
  ['Aceptaciones perdidas por carrera', (r) => r.contadores.aceptacionesFallidas, 0, ''],
  ['POST /despacho/solicitudes p50', (r) => r.solicitud.p50, 1, ' ms'],
  ['POST /despacho/solicitudes p95', (r) => r.solicitud.p95, 1, ' ms'],
  ['POST /despacho/solicitudes p99', (r) => r.solicitud.p99, 1, ' ms'],
  ['Tiempo hasta la asignación p50', (r) => r.asignacion.p50, 1, ' ms'],
  ['Tiempo hasta la asignación p95', (r) => r.asignacion.p95, 1, ' ms'],
  ['Tiempo hasta la asignación p99', (r) => r.asignacion.p99, 1, ' ms'],
  ['GET /health p50', (r) => r.salud.p50, 1, ' ms'],
  ['GET /health p95', (r) => r.salud.p95, 1, ' ms'],
  ['GET /health p99', (r) => r.salud.p99, 1, ' ms'],
  ['Lag del event loop p50', (r) => r.proceso.lagEventLoop.p50Ms, 1, ' ms'],
  ['Lag del event loop p99', (r) => r.proceso.lagEventLoop.p99Ms, 1, ' ms'],
  ['Lag del event loop máximo', (r) => r.proceso.lagEventLoop.maxMs, 1, ' ms'],
  ['CPU del proceso', (r) => r.proceso.cpu.porcentaje, 1, ' %'],
  ['Memoria RSS', (r) => r.proceso.memoria.rssMiB, 1, ' MiB'],
  ['Ubicaciones reportadas', (r) => r.contadores.ubicaciones, 0, ''],
];

/** Las que se comparan entre escenarios: menos es mejor en todas. */
const COMPARADAS = [
  ['POST /despacho/solicitudes p50', (r) => r.solicitud.p50, ' ms'],
  ['POST /despacho/solicitudes p99', (r) => r.solicitud.p99, ' ms'],
  ['Tiempo hasta la asignación p50', (r) => r.asignacion.p50, ' ms'],
  ['Tiempo hasta la asignación p99', (r) => r.asignacion.p99, ' ms'],
  ['GET /health p99', (r) => r.salud.p99, ' ms'],
  ['Lag del event loop p99', (r) => r.proceso.lagEventLoop.p99Ms, ' ms'],
  ['CPU del proceso', (r) => r.proceso.cpu.porcentaje, ' %'],
  ['Memoria RSS', (r) => r.proceso.memoria.rssMiB, ' MiB'],
];

function num(valor, decimales, unidad) {
  if (valor === null || valor === undefined) return 'n/d';
  const n = Number(valor);
  if (!Number.isFinite(n)) return 'n/d';
  return `${n.toFixed(decimales)}${unidad}`;
}

const promedio = (valores) => valores.reduce((a, b) => a + b, 0) / valores.length;

async function leer(archivo) {
  try {
    return JSON.parse(await readFile(new URL(archivo, DATOS), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function tablaEscenario(datos) {
  const reps = datos.resultados;
  const encabezado = ['Métrica', ...reps.map((r) => `Repetición ${r.repeticion}`), 'Promedio'];
  const lineas = [
    `| ${encabezado.join(' | ')} |`,
    `|${encabezado.map(() => ' --- ').join('|')}|`,
  ];
  for (const [etiqueta, leerValor, decimales, unidad] of FILAS) {
    const valores = reps.map((r) => Number(leerValor(r)));
    const celdas = valores.map((v) => num(v, decimales, unidad));
    lineas.push(`| ${etiqueta} | ${celdas.join(' | ')} | ${num(promedio(valores), decimales, unidad)} |`);
  }
  return lineas.join('\n');
}

/**
 * Los choferes reportan cada `intervalo` ms, pero bajo carga cada vuelta de su bucle espera al
 * servidor, así que la cadencia real se degrada. La diferencia entre lo teórico y lo observado
 * es un dato del límite del sistema, no un defecto del instrumento.
 */
function cadencia(datos) {
  const p = datos.parametros;
  const reps = datos.resultados;
  const teorico = (p.choferes * p.duracionSegundos * 1000) / p.intervaloUbicacion;
  const real = promedio(reps.map((r) => r.contadores.ubicaciones));
  const segundos = promedio(reps.map((r) => r.segundos));
  return {
    teorico: Math.round(teorico),
    real: Math.round(real),
    intervaloReal: (p.choferes * segundos * 1000) / real,
  };
}

function bloque(escenario, datos) {
  const p = datos.parametros;
  const c = cadencia(datos);
  return [
    `### ${escenario.titulo}`,
    '',
    `${p.choferes} choferes y ${p.pasajeros} pasajeros, ventana de ${p.duracionSegundos} s, `
      + `${p.repeticiones} repeticiones. Geometría \`${p.geometria ?? 'densa'}\`. `
      + `Datos crudos: [\`${escenario.archivo}\`](datos/${escenario.archivo}).`,
    '',
    tablaEscenario(datos),
    '',
    `Cadencia de ubicaciones: ${c.real.toLocaleString('es-AR')} reportes por repetición frente a `
      + `${c.teorico.toLocaleString('es-AR')} teóricos si los ${p.choferes} choferes sostuvieran `
      + `el intervalo de ${p.intervaloUbicacion / 1000} s. Bajo carga el intervalo efectivo sube a `
      + `unos ${(c.intervaloReal / 1000).toFixed(1)} s, porque cada vuelta del bucle del chofer `
      + `espera al servidor.`,
    '',
  ].join('\n');
}

function comparacion(a, b) {
  const lineas = [
    '### Comparación',
    '',
    '| Métrica | Ingenua | Final (lotes) | Diferencia |',
    '| --- | --- | --- | --- |',
  ];
  for (const [etiqueta, leerValor, unidad] of COMPARADAS) {
    const va = promedio(a.resultados.map((r) => Number(leerValor(r))));
    const vb = promedio(b.resultados.map((r) => Number(leerValor(r))));
    const delta = va === 0 ? 0 : ((vb - va) / va) * 100;
    const signo = delta > 0 ? '+' : '';
    lineas.push(`| ${etiqueta} | ${num(va, 1, unidad)} | ${num(vb, 1, unidad)} | ${signo}${delta.toFixed(1)} % |`);
  }
  lineas.push('');
  lineas.push('Los valores son el promedio de las repeticiones. Una diferencia negativa es una mejora: '
    + 'en todas estas métricas, menos es mejor.');
  lineas.push('');
  return lineas.join('\n');
}

const cargados = [];
for (const escenario of ESCENARIOS) {
  const datos = await leer(escenario.archivo);
  if (datos) cargados.push({ escenario, datos });
  else console.warn(`Aviso: falta ${escenario.archivo}, se omite del informe.`);
}

if (cargados.length === 0) {
  console.error('No hay ningún archivo de datos en docs/mediciones/datos/.');
  process.exit(1);
}

const partes = ['## Resultados', ''];
for (const { escenario, datos } of cargados) partes.push(bloque(escenario, datos));
if (cargados.length === 2) partes.push(comparacion(cargados[0].datos, cargados[1].datos));

const informe = await readFile(INFORME, 'utf8');
const desde = informe.indexOf(INICIO);
const hasta = informe.indexOf(FIN);
if (desde < 0 || hasta < 0) {
  console.error(`No encontré los marcadores ${INICIO} y ${FIN} en docs/mediciones.md.`);
  process.exit(1);
}

const nuevo = `${informe.slice(0, desde + INICIO.length)}\n\n${partes.join('\n')}\n${informe.slice(hasta)}`;
await writeFile(INFORME, nuevo);
console.info(`Informe actualizado con ${cargados.length} escenario(s).`);
