import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';
import { DESTINO, ORIGEN, sesionAdministrador, sesionOperador } from '../ayudas/viajes.js';

async function sesionConRol(app, rol) {
  const email = `${rol}-${randomUUID()}@taxii.test`;
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre: `Persona ${rol}`, rol,
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario, token: login.cuerpo.tokens.acceso };
}

test('el panel de solicitudes no es accesible sin sesión ni con roles ajenos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sinSesion = await peticion(app.baseUrl, '/operador/solicitudes');
  assert.equal(sinSesion.estado, 401);
  assert.equal(sinSesion.cuerpo.error.codigo, 'TOKEN_REQUERIDO');

  for (const rol of ['pasajero', 'chofer']) {
    const { token } = await sesionConRol(app, rol);
    const respuesta = await peticion(app.baseUrl, '/operador/solicitudes', { token });
    assert.equal(respuesta.estado, 403, `rol ${rol}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(respuesta.cuerpo.solicitudes, undefined);
  }

  for (const sesion of [await sesionOperador(app), await sesionAdministrador(app)]) {
    const permitido = await peticion(app.baseUrl, '/operador/solicitudes', { token: sesion.token });
    assert.equal(permitido.estado, 200);
    assert.deepEqual(permitido.cuerpo, { solicitudes: [], siguienteCursor: null, total: 0 });
  }
});

test('el caso de uso de despacho también rechaza roles ajenos fuera de HTTP', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  for (const rol of ['pasajero', 'chofer']) {
    await assert.rejects(
      app.casosDespacho.listarSolicitudesOperacion({ actor: { id: `actor-${rol}`, rol } }),
      (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
    );
  }
});

test('el listado no expone ofertas completas, hashes ni datos personales', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const operador = await sesionOperador(app);
  const email = `pasajero-${randomUUID()}@taxii.test`;
  const alta = await peticion(app.baseUrl, '/auth/registro', {
    method: 'POST',
    body: { email, nombre: 'Persona de prueba', contrasena: 'Password123!', rol: 'pasajero' },
  });
  assert.equal(alta.estado, 201, JSON.stringify(alta.cuerpo));

  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200);
  const pasajero = login.cuerpo;

  const solicitud = await peticion(app.baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: pasajero.tokens.acceso,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });
  assert.equal(solicitud.estado, 201, JSON.stringify(solicitud.cuerpo));

  const respuesta = await peticion(app.baseUrl, '/operador/solicitudes', {
    token: operador.token,
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  assert.equal(respuesta.cuerpo.total, 1);

  const [item] = respuesta.cuerpo.solicitudes;
  assert.equal(item.id, solicitud.cuerpo.solicitud.id);
  assert.equal(item.ofertasEmitidas, 0);
  assert.equal(item.ofertasVigentes, 0);
  assert.equal('ofertas' in item, false);
  assert.equal(Object.values(item).some(Array.isArray), false);

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'hashContrasena', 'contrasena', 'refresh', 'tokens', 'sesion', 'acceso',
    '@taxii.test', '@test.local', 'Persona de prueba', '+54',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});

test('el panel de solicitudes rechaza campos desconocidos y contaminación de prototipo',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const operador = await sesionOperador(app);
    for (const consulta of [
      '?desconocido=1',
      '?__proto__=administrador',
      '?__proto__[rol]=administrador',
      '?constructor[prototype][rol]=administrador',
    ]) {
      const respuesta = await peticion(app.baseUrl, `/operador/solicitudes${consulta}`, {
        token: operador.token,
      });
      assert.equal(respuesta.estado, 400, `consulta ${consulta}`);
      assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', `consulta ${consulta}`);
      assert.equal(respuesta.cuerpo.solicitudes, undefined, `consulta ${consulta}`);
    }

    assert.equal({}.rol, undefined);
  });
