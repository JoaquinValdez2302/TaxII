import { register } from 'node:module';
import { cargarEntornoOtel } from '../../config/entornoOtel.js';

const entornoOtel = cargarEntornoOtel();

if (entornoOtel.telemetriaActiva) {
  // El hook debe registrarse antes de que se evalúen express, pg o el servidor.
  register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);
  const { iniciarTelemetria } = await import('./otel.js');
  await iniciarTelemetria(entornoOtel);
}
