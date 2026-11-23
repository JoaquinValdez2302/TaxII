import test from 'node:test';
import assert from 'node:assert/strict';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import { sesionAdministrador } from '../ayudas/viajes.js';

test('GET /metricas expone CPU del proceso y el reinicio la deja en cero', async (t) => {
  const app = await crearAppDePrueba();
  t.after(app.cerrar);
  const admin = await sesionAdministrador(app);

  const sinSesion = await peticion(app.baseUrl, '/metricas');
  assert.equal(sinSesion.estado, 401);

  const respuesta = await peticion(app.baseUrl, '/metricas', { token: admin.token });
  assert.equal(respuesta.estado, 200);
  assert.deepEqual(Object.keys(respuesta.cuerpo.cpu).sort(), [
    'intervaloMs', 'porcentaje', 'sistemaMs', 'totalMs', 'usuarioMs',
  ]);

  const reinicio = await peticion(app.baseUrl, '/metricas/reiniciar', {
    method: 'POST', token: admin.token,
  });
  assert.equal(reinicio.estado, 204);

  const posterior = await peticion(app.baseUrl, '/metricas', { token: admin.token });
  assert.ok(posterior.cuerpo.cpu.intervaloMs >= 0);
  assert.ok(posterior.cuerpo.cpu.intervaloMs < 100);
  assert.ok(Number.isFinite(posterior.cuerpo.cpu.porcentaje));
});
