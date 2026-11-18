let habilitada = false;
let apagado = null;

export function marcarTelemetriaHabilitada(valor = true) {
  habilitada = Boolean(valor);
}

export function telemetriaHabilitada() {
  return habilitada;
}

export function registrarApagadoTelemetria(fn) {
  apagado = typeof fn === 'function' ? fn : null;
}

export async function detenerTelemetria() {
  const fn = apagado;
  apagado = null;
  habilitada = false;
  if (fn) {
    await fn();
  }
}
