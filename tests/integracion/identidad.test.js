import test from 'node:test';
import assert from 'node:assert/strict';
import {
  crearAppDePrueba,
  crearUsuarioDirecto,
  peticion,
  registrarYEntrar,
} from '../ayudas/app.js';

test('registro, login y consulta del propio perfil', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const registro = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: {
      email: '  Pasajero@Ejemplo.com ',
      nombre: '  Pasajero Ejemplo ',
      contrasena: 'Segura123',
      rol: 'pasajero',
    },
  });

  assert.equal(registro.estado, 201);
  assert.equal(registro.cuerpo.usuario.email, 'pasajero@ejemplo.com');
  assert.equal(registro.cuerpo.usuario.nombre, 'Pasajero Ejemplo');
  assert.equal(registro.cuerpo.usuario.rol, 'pasajero');
  assert.equal(registro.cuerpo.usuario.hashContrasena, undefined);

  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: 'pasajero@ejemplo.com', contrasena: 'Segura123' },
  });

  assert.equal(login.estado, 200);
  assert.equal(login.cuerpo.tokens.tipo, 'Bearer');
  assert.equal(login.encabezados.get('cache-control'), 'no-store');
  assert.ok(login.cuerpo.tokens.acceso);
  assert.ok(login.cuerpo.tokens.refresco);
  assert.ok(login.cuerpo.tokens.expiraEnAcceso);

  const perfil = await peticion(app.baseUrl, '/auth/me', {
    token: login.cuerpo.tokens.acceso,
  });

  assert.equal(perfil.estado, 200);
  assert.equal(perfil.cuerpo.usuario.email, 'pasajero@ejemplo.com');
  assert.ok(perfil.encabezados.get('x-request-id'));
});

test('rechaza duplicados, roles no públicos y campos desconocidos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const datos = {
    email: 'duplicado@ejemplo.com',
    nombre: 'Persona',
    contrasena: 'Segura123',
    rol: 'pasajero',
  };

  assert.equal((await peticion(app.baseUrl, '/auth/registro', { method: 'POST', body: datos })).estado, 201);

  const duplicado = await peticion(app.baseUrl, '/auth/registro', { method: 'POST', body: datos });
  assert.equal(duplicado.estado, 409);
  assert.equal(duplicado.cuerpo.error.codigo, 'EMAIL_YA_REGISTRADO');

  const administrador = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { ...datos, email: 'admin-falso@ejemplo.com', rol: 'administrador' },
  });
  assert.equal(administrador.estado, 400);
  assert.equal(administrador.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const campoExtra = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { ...datos, email: 'extra@ejemplo.com', esAdmin: true },
  });
  assert.equal(campoExtra.estado, 400);
  assert.equal(campoExtra.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const contrasenaDebil = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { ...datos, email: 'debil@ejemplo.com', contrasena: '12345678' },
  });
  assert.equal(contrasenaDebil.estado, 400);
});

test('rechaza JSON malformado con un error uniforme', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const respuesta = await fetch(`${app.baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-request-id': 'prueba-json' },
    body: '{ esto no es json',
  });

  assert.equal(respuesta.status, 400);
  const cuerpo = await respuesta.json();
  assert.equal(cuerpo.error.codigo, 'JSON_INVALIDO');
  assert.equal(cuerpo.error.requestId, 'prueba-json');
  assert.equal(respuesta.headers.get('x-request-id'), 'prueba-json');
});

test('rota el refresco, revoca al cerrar sesión y rechaza tokens inválidos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sesion = await registrarYEntrar(app, { email: 'sesion@ejemplo.com' });
  assert.equal(sesion.login.estado, 200);

  const renovada = await peticion(app.baseUrl, '/auth/refresh', {
    method: 'POST',
    body: { refresco: sesion.refresco },
  });
  assert.equal(renovada.estado, 200);
  assert.notEqual(renovada.cuerpo.tokens.refresco, sesion.refresco);
  assert.notEqual(renovada.cuerpo.tokens.acceso, sesion.token);

  const reintento = await peticion(app.baseUrl, '/auth/refresh', {
    method: 'POST',
    body: { refresco: sesion.refresco },
  });
  assert.equal(reintento.estado, 401);
  assert.equal(reintento.cuerpo.error.codigo, 'REFRESCO_INVALIDO');

  const perfil = await peticion(app.baseUrl, '/auth/me', {
    token: renovada.cuerpo.tokens.acceso,
  });
  assert.equal(perfil.estado, 200);

  const cierre = await peticion(app.baseUrl, '/auth/logout', {
    method: 'POST',
    token: renovada.cuerpo.tokens.acceso,
    body: {},
  });
  assert.equal(cierre.estado, 204);

  const revocado = await peticion(app.baseUrl, '/auth/me', {
    token: renovada.cuerpo.tokens.acceso,
  });
  assert.equal(revocado.estado, 401);
  assert.equal(revocado.cuerpo.error.codigo, 'SESION_REVOCADA');

  const sinToken = await peticion(app.baseUrl, '/auth/me');
  assert.equal(sinToken.estado, 401);
  assert.equal(sinToken.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  const tokenFalso = await peticion(app.baseUrl, '/auth/me', {
    token: 'abc.def.ghi',
  });
  assert.equal(tokenFalso.estado, 401);
  assert.equal(tokenFalso.cuerpo.error.codigo, 'TOKEN_INVALIDO');
});

test('recuperación de contraseña: token de un solo uso y revocación de sesiones', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sesion = await registrarYEntrar(app, { email: 'recuperacion@ejemplo.com' });

  const solicitud = await peticion(app.baseUrl, '/auth/recuperacion', {
    method: 'POST',
    body: { email: 'recuperacion@ejemplo.com' },
  });
  assert.equal(solicitud.estado, 202);

  const envio = app.notificador.ultimoPara('recuperacion@ejemplo.com');
  assert.ok(envio?.token);

  const confirmacion = await peticion(app.baseUrl, '/auth/recuperacion/confirmar', {
    method: 'POST',
    body: { token: envio.token, nuevaContrasena: 'NuevaClave123' },
  });
  assert.equal(confirmacion.estado, 200);

  const sesionRevocada = await peticion(app.baseUrl, '/auth/me', { token: sesion.token });
  assert.equal(sesionRevocada.estado, 401);
  assert.equal(sesionRevocada.cuerpo.error.codigo, 'SESION_REVOCADA');

  const anterior = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: 'recuperacion@ejemplo.com', contrasena: 'Segura123' },
  });
  assert.equal(anterior.estado, 401);

  const nueva = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: 'recuperacion@ejemplo.com', contrasena: 'NuevaClave123' },
  });
  assert.equal(nueva.estado, 200);

  const reutilizado = await peticion(app.baseUrl, '/auth/recuperacion/confirmar', {
    method: 'POST',
    body: { token: envio.token, nuevaContrasena: 'OtraClave123' },
  });
  assert.equal(reutilizado.estado, 400);
  assert.equal(reutilizado.cuerpo.error.codigo, 'TOKEN_RECUPERACION_INVALIDO');

  const inexistente = await peticion(app.baseUrl, '/auth/recuperacion', {
    method: 'POST',
    body: { email: 'nadie@ejemplo.com' },
  });
  assert.equal(inexistente.estado, 202);
  assert.equal(app.notificador.ultimoPara('nadie@ejemplo.com'), null);
});

test('autorización por rol y por recurso', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const admin = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: 'admin@ejemplo.com',
    rol: 'administrador',
  });

  const loginAdmin = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: 'admin@ejemplo.com', contrasena: 'Password123!' },
  });
  assert.equal(loginAdmin.estado, 200);

  const a = await registrarYEntrar(app, { email: 'a@ejemplo.com' });
  const b = await registrarYEntrar(app, { email: 'b@ejemplo.com' });

  const ajeno = await peticion(app.baseUrl, `/auth/usuarios/${b.usuario.id}`, {
    token: a.token,
  });
  assert.equal(ajeno.estado, 403);
  assert.equal(ajeno.cuerpo.error.codigo, 'NO_PUEDE_VER_USUARIO');

  const propio = await peticion(app.baseUrl, `/auth/usuarios/${a.usuario.id}`, {
    token: a.token,
  });
  assert.equal(propio.estado, 200);

  const verAdmin = await peticion(app.baseUrl, `/auth/usuarios/${b.usuario.id}`, {
    token: loginAdmin.cuerpo.tokens.acceso,
  });
  assert.equal(verAdmin.estado, 200);

  const bloquearSinRol = await peticion(app.baseUrl, `/auth/usuarios/${b.usuario.id}/estado`, {
    method: 'PATCH',
    token: a.token,
    body: { estado: 'bloqueado' },
  });
  assert.equal(bloquearSinRol.estado, 403);
  assert.equal(bloquearSinRol.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  const bloquear = await peticion(app.baseUrl, `/auth/usuarios/${b.usuario.id}/estado`, {
    method: 'PATCH',
    token: loginAdmin.cuerpo.tokens.acceso,
    body: { estado: 'bloqueado' },
  });
  assert.equal(bloquear.estado, 200);
  assert.equal(bloquear.cuerpo.usuario.estado, 'bloqueado');

  const tokenBloqueado = await peticion(app.baseUrl, '/auth/me', { token: b.token });
  assert.equal(tokenBloqueado.estado, 401);
  assert.equal(tokenBloqueado.cuerpo.error.codigo, 'SESION_REVOCADA');

  const loginBloqueado = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: 'b@ejemplo.com', contrasena: 'Password123!' },
  });
  assert.equal(loginBloqueado.estado, 401);
  assert.equal(loginBloqueado.cuerpo.error.codigo, 'CUENTA_BLOQUEADA');

  const reactivar = await peticion(app.baseUrl, `/auth/usuarios/${b.usuario.id}/estado`, {
    method: 'PATCH',
    token: loginAdmin.cuerpo.tokens.acceso,
    body: { estado: 'activo' },
  });
  assert.equal(reactivar.estado, 200);

  const tokenViejo = await peticion(app.baseUrl, '/auth/me', { token: b.token });
  assert.equal(tokenViejo.estado, 401);
  assert.equal(tokenViejo.cuerpo.error.codigo, 'SESION_REVOCADA');

  const loginReactivado = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST',
    body: { email: 'b@ejemplo.com', contrasena: 'Password123!' },
  });
  assert.equal(loginReactivado.estado, 200);

  const autoBloqueo = await peticion(app.baseUrl, `/auth/usuarios/${admin.id}/estado`, {
    method: 'PATCH',
    token: loginAdmin.cuerpo.tokens.acceso,
    body: { estado: 'bloqueado' },
  });
  assert.equal(autoBloqueo.estado, 409);
  assert.equal(autoBloqueo.cuerpo.error.codigo, 'NO_PUEDE_BLOQUEARSE_A_SI_MISMO');

  const inexistente = await peticion(
    app.baseUrl,
    '/auth/usuarios/00000000-0000-4000-8000-000000000000',
    { token: loginAdmin.cuerpo.tokens.acceso },
  );
  assert.equal(inexistente.estado, 404);
});

test('CORS restringido y endpoints de salud', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const salud = await peticion(app.baseUrl, '/health');
  assert.equal(salud.estado, 200);
  assert.equal(salud.cuerpo.estado, 'vivo');

  const listo = await peticion(app.baseUrl, '/ready');
  assert.equal(listo.estado, 200);
  assert.equal(listo.cuerpo.estado, 'listo');

  const permitido = await fetch(`${app.baseUrl}/health`, {
    headers: { origin: 'http://permitido.test' },
  });
  assert.equal(permitido.status, 200);
  assert.equal(permitido.headers.get('access-control-allow-origin'), 'http://permitido.test');

  const denegado = await peticion(app.baseUrl, '/health', {
    headers: { origin: 'http://malicioso.test' },
  });
  assert.equal(denegado.estado, 403);
  assert.equal(denegado.cuerpo.error.codigo, 'ORIGEN_NO_PERMITIDO');
});

test('la ruta inexistente devuelve 404 uniforme', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const respuesta = await peticion(app.baseUrl, '/no-existe');
  assert.equal(respuesta.estado, 404);
  assert.equal(respuesta.cuerpo.error.codigo, 'RUTA_NO_ENCONTRADA');
  assert.ok(respuesta.cuerpo.error.requestId);
});

test('idempotencia en el registro: misma clave y cuerpo, un solo usuario', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const cuerpo = {
    email: 'idempotente@ejemplo.com',
    nombre: 'Idempotente',
    contrasena: 'Segura123',
    rol: 'pasajero',
  };
  const headers = { 'idempotency-key': 'registro-1' };

  const primera = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: cuerpo,
    headers,
  });
  assert.equal(primera.estado, 201);

  const segunda = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: cuerpo,
    headers,
  });
  assert.equal(segunda.estado, 201);
  assert.equal(segunda.cuerpo.usuario.id, primera.cuerpo.usuario.id);
  assert.equal(segunda.encabezados.get('idempotent-replayed'), 'true');
  assert.equal(app.repositorios.usuarios.cantidad(), 1);

  const distinta = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { ...cuerpo, nombre: 'Otro Nombre' },
    headers,
  });
  assert.equal(distinta.estado, 409);
  assert.equal(distinta.cuerpo.error.codigo, 'CLAVE_IDEMPOTENCIA_REUTILIZADA');

  const claveInvalida = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { ...cuerpo, email: 'otro@ejemplo.com' },
    headers: { 'idempotency-key': 'clave con espacios' },
  });
  assert.equal(claveInvalida.estado, 400);
  assert.equal(claveInvalida.cuerpo.error.codigo, 'CLAVE_IDEMPOTENCIA_INVALIDA');
});

test('idempotencia concurrente: un solo alta aunque lleguen dos pedidos juntos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const cuerpo = {
    email: 'concurrente-idem@ejemplo.com',
    nombre: 'Concurrente',
    contrasena: 'Segura123',
    rol: 'pasajero',
  };
  const opciones = {
    method: 'POST',
    body: cuerpo,
    headers: { 'idempotency-key': 'registro-concurrente' },
  };

  const respuestas = await Promise.all([
    peticion(app.baseUrl, '/auth/registro', opciones),
    peticion(app.baseUrl, '/auth/registro', opciones),
  ]);

  const estados = respuestas.map((respuesta) => respuesta.estado).sort();
  assert.ok(estados.includes(201), `estados: ${estados}`);
  for (const estado of estados) {
    assert.ok([201, 409].includes(estado), `estado inesperado: ${estado}`);
  }
  assert.equal(app.repositorios.usuarios.cantidad(), 1);

  const reintento = await peticion(app.baseUrl, '/auth/registro', opciones);
  assert.equal(reintento.estado, 201);
  assert.equal(reintento.encabezados.get('idempotent-replayed'), 'true');
});

test('idempotencia en la solicitud de recuperación: una sola notificación', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  await registrarYEntrar(app, { email: 'idem-recuperacion@ejemplo.com' });

  const opciones = {
    method: 'POST',
    body: { email: 'idem-recuperacion@ejemplo.com' },
    headers: { 'idempotency-key': 'recuperacion-1' },
  };

  const primera = await peticion(app.baseUrl, '/auth/recuperacion', opciones);
  const segunda = await peticion(app.baseUrl, '/auth/recuperacion', opciones);

  assert.equal(primera.estado, 202);
  assert.equal(segunda.estado, 202);
  assert.equal(segunda.encabezados.get('idempotent-replayed'), 'true');
  assert.equal(app.notificador.todos().length, 1);
});
