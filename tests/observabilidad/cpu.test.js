import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { leerCpuProceso, reiniciarCpuProceso } from '../../src/infra/observabilidad/cpu.js';

test('la lectura de CPU del proceso es acumulable y reiniciable', () => {
  reiniciarCpuProceso();
  const inicial = leerCpuProceso();
  assert.ok(inicial.intervaloMs >= 0);
  assert.ok(inicial.intervaloMs < 100);

  const fin = performance.now() + 30;
  while (performance.now() < fin) {
    Math.sqrt(performance.now());
  }

  const siguiente = leerCpuProceso();
  for (const campo of ['porcentaje', 'usuarioMs', 'sistemaMs', 'totalMs', 'intervaloMs']) {
    assert.ok(Number.isFinite(siguiente[campo]), `${campo} no es finito`);
    assert.ok(siguiente[campo] >= 0, `${campo} es negativo`);
  }
  assert.ok(siguiente.intervaloMs >= 1);

  reiniciarCpuProceso();
  assert.ok(leerCpuProceso().intervaloMs < 100);
});
