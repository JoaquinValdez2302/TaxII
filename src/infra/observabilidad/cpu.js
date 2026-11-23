import { performance } from 'node:perf_hooks';

let anterior = null;

export function reiniciarCpuProceso() {
  anterior = { uso: process.cpuUsage(), instante: performance.now() };
}

export function leerCpuProceso() {
  const uso = process.cpuUsage();
  const instante = performance.now();

  if (!anterior) {
    anterior = { uso, instante };
    return {
      porcentaje: 0,
      usuarioMs: 0,
      sistemaMs: 0,
      totalMs: 0,
      intervaloMs: 0,
    };
  }

  const usuarioMs = Math.max(0, (uso.user - anterior.uso.user) / 1000);
  const sistemaMs = Math.max(0, (uso.system - anterior.uso.system) / 1000);
  const intervaloMs = Math.max(0, instante - anterior.instante);
  anterior = { uso, instante };

  return {
    porcentaje: intervaloMs > 0
      ? Number((((usuarioMs + sistemaMs) / intervaloMs) * 100).toFixed(2))
      : 0,
    usuarioMs: Number(usuarioMs.toFixed(2)),
    sistemaMs: Number(sistemaMs.toFixed(2)),
    totalMs: Number((usuarioMs + sistemaMs).toFixed(2)),
    intervaloMs: Number(intervaloMs.toFixed(2)),
  };
}
