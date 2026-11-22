import { monitorEventLoopDelay } from 'node:perf_hooks';

/**
 * Lag del event loop, medido por el propio servidor.
 *
 * La sección 11.2 del enunciado lo pide así de forma explícita: instrumentando el proceso con
 * `monitorEventLoopDelay` y exponiendo el resultado, no estimándolo desde afuera. Un generador
 * de carga externo sólo ve latencia de respuesta, que mezcla el lag con el trabajo real de cada
 * pedido; esto mide cuánto tarda el bucle en atender un temporizador que debía dispararse ya,
 * que es la señal de que el hilo está ocupado.
 *
 * La resolución de 10 ms es la granularidad del muestreo: valores más finos agregan ruido sin
 * agregar información para lo que se quiere observar acá.
 *
 * El histograma arranca al importar el módulo y acumula desde entonces. Para comparar dos
 * escenarios hay que reiniciarlo entre uno y otro, porque si no el segundo arrastra la cola del
 * primero; para eso está `reiniciarLagEventLoop`.
 */
const histograma = monitorEventLoopDelay({ resolution: 10 });
histograma.enable();

const A_MS = 1e6;

export function leerLagEventLoop() {
  return {
    minMs: Number((histograma.min / A_MS).toFixed(3)),
    mediaMs: Number((histograma.mean / A_MS).toFixed(3)),
    p50Ms: Number((histograma.percentile(50) / A_MS).toFixed(3)),
    p95Ms: Number((histograma.percentile(95) / A_MS).toFixed(3)),
    p99Ms: Number((histograma.percentile(99) / A_MS).toFixed(3)),
    maxMs: Number((histograma.max / A_MS).toFixed(3)),
    muestras: histograma.count,
  };
}

export function reiniciarLagEventLoop() {
  histograma.reset();
}

export function leerMemoria() {
  const { rss, heapUsed, heapTotal, external } = process.memoryUsage();
  const aMiB = (bytes) => Number((bytes / 1024 / 1024).toFixed(2));
  return {
    rssMiB: aMiB(rss),
    heapUsadoMiB: aMiB(heapUsed),
    heapTotalMiB: aMiB(heapTotal),
    externoMiB: aMiB(external),
  };
}
