import test from 'node:test';
import assert from 'node:assert/strict';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';

async function enviarCrudo(baseUrl, ruta, cuerpo, headers = {}) {
  const respuesta = await fetch(`${baseUrl}${ruta}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: cuerpo,
  });
  const texto = await respuesta.text();
  return {
    estado: respuesta.status,
    cuerpo: texto ? JSON.parse(texto) : null,
    encabezados: respuesta.headers,
  };
}

test('rechaza contaminación de prototipos sin contaminar el objeto global', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const payloads = [
    '{"email":"proto@ejemplo.com","nombre":"Proto","contrasena":"Segura123","rol":"pasajero","__proto__":{"contaminado":true}}',
    '{"email":"proto2@ejemplo.com","nombre":"Proto","contrasena":"Segura123","rol":"pasajero","constructor":{"prototype":{"contaminado":true}}}',
  ];

  for (const payload of payloads) {
    const respuesta = await enviarCrudo(app.baseUrl, '/auth/registro', payload);
    assert.equal(respuesta.estado, 400);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS');
    assert.equal({}.contaminado, undefined);
    assert.equal(Object.prototype.contaminado, undefined);
  }
});

test('los logins exitosos no consumen el presupuesto del limitador', async (t) => {
  // La defensa existe contra la adivinación de credenciales, y adivinar produce fallos. Si
  // los aciertos contaran, se castigaría a quien usa bien el sistema: varias pestañas, un
  // cliente que reconecta, o una oficina entera detrás de una sola IP. También obligaba a
  // aflojar la protección del servidor para poder preparar una prueba de carga.
  const app = await crearAppDePrueba({ RATE_LIMIT_LOGIN_MAX: '3' });
  t.after(() => app.cerrar());

  const credenciales = { email: 'repetida@ejemplo.com', contrasena: 'Segura123' };
  const alta = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { ...credenciales, nombre: 'Repetida', rol: 'pasajero' },
  });
  assert.equal(alta.estado, 201);

  // Diez veces el límite, todas correctas: ninguna debe ser rechazada.
  for (let intento = 1; intento <= 30; intento += 1) {
    const respuesta = await peticion(app.baseUrl, '/auth/login', {
      method: 'POST', body: credenciales,
    });
    assert.equal(respuesta.estado, 200, `el intento correcto ${intento} fue rechazado`);
  }

  // Y la protección sigue intacta: tres fallos agotan el presupuesto.
  for (let intento = 1; intento <= 3; intento += 1) {
    const fallido = await peticion(app.baseUrl, '/auth/login', {
      method: 'POST', body: { ...credenciales, contrasena: 'Incorrecta123' },
    });
    assert.equal(fallido.estado, 401);
  }
  const limitado = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { ...credenciales, contrasena: 'Incorrecta123' },
  });
  assert.equal(limitado.estado, 429);
  assert.equal(limitado.cuerpo.error.codigo, 'DEMASIADOS_INTENTOS');
});

test('limita los intentos de login con 429 e información de reintento', async (t) => {
  const app = await crearAppDePrueba({ RATE_LIMIT_LOGIN_MAX: '3' });
  t.after(() => app.cerrar());

  for (let intento = 1; intento <= 3; intento += 1) {
    const respuesta = await peticion(app.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email: 'nadie@ejemplo.com', contrasena: 'Incorrecta123' },
    });
    assert.equal(respuesta.estado, 401);
    assert.equal(respuesta.encabezados.get('x-ratelimit-limit'), '3');
  }

  const limitado = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: 'nadie@ejemplo.com', contrasena: 'Incorrecta123' },
  });

  assert.equal(limitado.estado, 429);
  assert.equal(limitado.cuerpo.error.codigo, 'DEMASIADOS_INTENTOS');
  assert.ok(Number(limitado.encabezados.get('retry-after')) >= 1);
  assert.equal(limitado.encabezados.get('x-ratelimit-remaining'), '0');
});

test('las cargas de inyección SQL no alteran la autenticación', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const payloads = [
    "' OR 1=1 --",
    "admin@taxii.test' OR '1'='1",
    "admin@taxii.test'--",
    'admin@taxii.test"; DROP TABLE identidad.usuarios; --',
  ];

  for (const email of payloads) {
    const respuesta = await peticion(app.baseUrl, '/auth/login', {
      method: 'POST',
      body: { email, contrasena: 'Cualquiera123' },
    });
    assert.ok([400, 401].includes(respuesta.estado), `estado inesperado: ${respuesta.estado}`);
    assert.notEqual(respuesta.estado, 500);
  }

  const registro = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: {
      email: "x@y.com' OR '1'='1",
      nombre: 'Inyección',
      contrasena: 'Segura123',
      rol: 'pasajero',
    },
  });
  assert.equal(registro.estado, 400);
});

test('rechaza cuerpos demasiado grandes', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const respuesta = await enviarCrudo(
    app.baseUrl,
    '/auth/registro',
    JSON.stringify({ email: `${'x'.repeat(150_000)}@ejemplo.com` }),
  );

  assert.equal(respuesta.estado, 413);
  assert.equal(respuesta.cuerpo.error.codigo, 'CUERPO_DEMASIADO_GRANDE');
});

test('no devuelve hashes ni secretos en las respuestas', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const registro = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: {
      email: 'sin-secretos@ejemplo.com',
      nombre: 'Sin Secretos',
      contrasena: 'Segura123',
      rol: 'pasajero',
    },
  });

  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: 'sin-secretos@ejemplo.com', contrasena: 'Segura123' },
  });

  const serializado = JSON.stringify({ registro: registro.cuerpo, login: login.cuerpo });
  for (const prohibido of ['hashContrasena', 'hash_contrasena', 'Password123', 'Segura123']) {
    assert.equal(serializado.includes(prohibido), false, `se filtró ${prohibido}`);
  }

  const campoExtra = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: {
      email: 'sin-secretos@ejemplo.com',
      contrasena: 'Segura123',
      rol: 'administrador',
    },
  });
  assert.equal(campoExtra.estado, 400);
  assert.equal(campoExtra.cuerpo.error.codigo, 'DATOS_INVALIDOS');
});
