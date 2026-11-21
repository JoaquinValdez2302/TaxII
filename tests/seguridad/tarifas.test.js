import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370' };
const DESTINO = { latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200' };
const DATOS_COTIZACION = { origen: ORIGEN, destino: DESTINO };

const PARAMETROS = {
  moneda: 'ARS',
  viaje: { base: 800, porKm: 300, porMinuto: 50 },
  cargoCancelacion: { base: 500, porKm: 50, maximo: 3_000 },
  comisionPct: 20,
};

function mapasFijos() {
  return {
    async estimarRuta() {
      return { distanciaMetros: 1_500, duracionSegundos: 300 };
    },
  };
}

async function sesion(app, rol) {
  const email = `${rol}-${randomUUID()}@taxii.test`;
  await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre: `Persona ${rol}`, rol,
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario: login.cuerpo.usuario, token: login.cuerpo.tokens.acceso, email };
}

async function cotizar(app, token) {
  return peticion(app.baseUrl, '/tarifas/cotizaciones', {
    method: 'POST', token, body: DATOS_COTIZACION,
  });
}

test('las rutas de tarifas no son accesibles sin sesión ni con el rol equivocado', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());

  const protegidas = [
    ['POST', '/tarifas/cotizaciones', DATOS_COTIZACION],
    ['GET', `/tarifas/cotizaciones/${randomUUID()}`, undefined],
    ['GET', '/admin/tarifas/parametros', undefined],
    ['PUT', '/admin/tarifas/parametros', PARAMETROS],
  ];

  for (const [metodo, ruta, body] of protegidas) {
    const respuesta = await peticion(app.baseUrl, ruta, { method: metodo, body });
    assert.equal(respuesta.estado, 401, `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'TOKEN_REQUERIDO', `${metodo} ${ruta}`);
    assert.equal(respuesta.cuerpo.cotizacion, undefined);
    assert.equal(respuesta.cuerpo.parametros, undefined);
  }

  for (const rol of ['chofer', 'operador', 'administrador']) {
    const actor = await sesion(app, rol);
    const quotation = await cotizar(app, actor.token);
    assert.equal(quotation.estado, 403, `cotizar como ${rol}`);
    assert.equal(quotation.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

    const lectura = await peticion(app.baseUrl, `/tarifas/cotizaciones/${randomUUID()}`, {
      token: actor.token,
    });
    assert.equal(lectura.estado, 403, `leer cotización como ${rol}`);
    assert.equal(lectura.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  }

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    const actor = await sesion(app, rol);
    const lectura = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
      token: actor.token,
    });
    assert.equal(lectura.estado, 403, `GET parámetros como ${rol}`);
    assert.equal(lectura.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

    const cambio = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
      method: 'PUT', token: actor.token, body: PARAMETROS,
    });
    assert.equal(cambio.estado, 403, `PUT parámetros como ${rol}`);
    assert.equal(cambio.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  }
});

test('una cotización no se filtra a otro pasajero ni a la operación', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());

  const duenio = await sesion(app, 'pasajero');
  const creada = await cotizar(app, duenio.token);
  assert.equal(creada.estado, 201, JSON.stringify(creada.cuerpo));
  const id = creada.cuerpo.cotizacion.id;

  const otroPasajero = await sesion(app, 'pasajero');
  const respuesta = await peticion(app.baseUrl, `/tarifas/cotizaciones/${id}`, {
    token: otroPasajero.token,
  });
  assert.equal(respuesta.estado, 403);
  assert.equal(respuesta.cuerpo.error.codigo, 'COTIZACION_AJENA');
  assert.equal(respuesta.cuerpo.cotizacion, undefined);

  // El administrador tampoco puede leer una cotización: la ruta es sólo para pasajeros.
  const administrador = await sesion(app, 'administrador');
  const negado = await peticion(app.baseUrl, `/tarifas/cotizaciones/${id}`, {
    token: administrador.token,
  });
  assert.equal(negado.estado, 403);
  assert.equal(negado.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  assert.equal(negado.cuerpo.cotizacion, undefined);
});

test('las respuestas de tarifas no exponen dueños, credenciales ni hashes', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());

  const pasajero = await sesion(app, 'pasajero');
  const creada = await cotizar(app, pasajero.token);
  assert.equal(creada.estado, 201);

  const propia = await peticion(app.baseUrl,
    `/tarifas/cotizaciones/${creada.cuerpo.cotizacion.id}`, { token: pasajero.token });
  assert.equal(propia.estado, 200);

  const serializado = JSON.stringify([creada.cuerpo, propia.cuerpo]);
  for (const prohibido of [
    'usuarioId', 'hashContrasena', 'contrasena', 'authorization', 'refresh',
    'tokens', 'acceso', 'sesion', 'email', pasajero.email,
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }

  const cotizacion = propia.cuerpo.cotizacion;
  for (const campo of ['id', 'origen', 'destino', 'importe', 'moneda', 'desglose']) {
    assert.notEqual(cotizacion[campo], undefined, campo);
  }
  assert.equal(cotizacion.usuarioId, undefined);
  assert.equal(cotizacion.parametrosId, undefined);
});

test('contaminación de prototipo e inyección con forma de UUID se rechazan', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());

  const pasajero = await sesion(app, 'pasajero');
  const administrador = await sesion(app, 'administrador');

  const conProto = JSON.parse(
    `{"origen":${JSON.stringify(ORIGEN)},"destino":${JSON.stringify(DESTINO)},`
      + '"__proto__":{"rol":"administrador"}}',
  );
  const protoPadre = await peticion(app.baseUrl, '/tarifas/cotizaciones', {
    method: 'POST', token: pasajero.token, body: conProto,
  });
  assert.equal(protoPadre.estado, 400);
  assert.equal(protoPadre.cuerpo.error.codigo, 'DATOS_INVALIDOS');
  assert.equal(protoPadre.cuerpo.cotizacion, undefined);

  const conConstructor = await peticion(app.baseUrl, '/tarifas/cotizaciones', {
    method: 'POST', token: pasajero.token,
    body: {
      ...DATOS_COTIZACION,
      constructor: { prototype: { rol: 'administrador' } },
    },
  });
  assert.equal(conConstructor.estado, 400);
  assert.equal(conConstructor.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const parametrosContaminados = JSON.parse(
    `{"moneda":"ARS","viaje":{"base":800,"porKm":300,"porMinuto":50,`
      + '"__proto__":{"base":0}},'
      + '"cargoCancelacion":{"base":500,"porKm":50,"maximo":3000}}',
  );
  const protoParametros = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    method: 'PUT', token: administrador.token, body: parametrosContaminados,
  });
  assert.equal(protoParametros.estado, 400);
  assert.equal(protoParametros.cuerpo.error.codigo, 'DATOS_INVALIDOS');
  assert.equal(protoParametros.cuerpo.parametros, undefined);

  for (const idInvalido of [
    '__proto__',
    'constructor',
    'prototype',
    encodeURIComponent("' OR 1=1 --"),
    encodeURIComponent('1;DROP TABLE tarifas.cotizaciones;--'),
  ]) {
    const respuesta = await peticion(app.baseUrl,
      `/tarifas/cotizaciones/${idInvalido}`, { token: pasajero.token });
    assert.equal(respuesta.estado, 400, idInvalido);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
    assert.equal(respuesta.cuerpo.cotizacion, undefined, idInvalido);
  }

  // Las reglas de importe y moneda también rechazan texto con forma de inyección.
  const monedaInyectada = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    method: 'PUT', token: administrador.token,
    body: { ...PARAMETROS, moneda: "ARS' OR '1'='1" },
  });
  assert.equal(monedaInyectada.estado, 400);
  assert.equal(monedaInyectada.cuerpo.error.codigo, 'DATOS_INVALIDOS');
});
