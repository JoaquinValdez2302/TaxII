import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370' };
const DESTINO = { latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200' };
const DATOS_COTIZACION = {
  origen: ORIGEN,
  destino: DESTINO,
  tipoVehiculo: 'auto',
  plazas: 1,
  accesible: false,
};

const NUEVOS_PARAMETROS = {
  moneda: 'USD',
  viaje: { base: 10, porKm: 2.5, porMinuto: 0.25 },
  cargoCancelacion: { base: 3, porKm: 0.1, maximo: 40 },
  comisionPct: 15,
};

const CAMPOS_COTIZACION = [
  'accesible', 'creadoEn', 'desglose', 'destino', 'distanciaMetros', 'duracionSegundos',
  'expiraEn', 'id', 'importe', 'moneda', 'origen', 'plazas', 'reglaReparto',
  'tipoVehiculo', 'versionParametros',
];

/** Mapa determinista: la cotización no depende de la distancia real entre coordenadas. */
function mapasFijos(distanciaMetros = 1_500, duracionSegundos = 300) {
  return {
    async estimarRuta() {
      return { distanciaMetros, duracionSegundos };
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

async function cotizar(app, token, datos = DATOS_COTIZACION) {
  return peticion(app.baseUrl, '/tarifas/cotizaciones', {
    method: 'POST', token, body: datos,
  });
}

test('POST /tarifas/cotizaciones responde 201 con desglose y persiste la cotización', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());
  const pasajero = await sesion(app, 'pasajero');

  const respuesta = await cotizar(app, pasajero.token);
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));

  const { cotizacion } = respuesta.cuerpo;
  assert.deepEqual(Object.keys(cotizacion).sort(), CAMPOS_COTIZACION);
  assert.equal(cotizacion.id, cotizacion.id.toLowerCase());
  assert.match(cotizacion.id, /^[0-9a-f-]{36}$/);
  assert.deepEqual(cotizacion.origen, ORIGEN);
  assert.deepEqual(cotizacion.destino, DESTINO);
  assert.equal(cotizacion.tipoVehiculo, 'auto');
  assert.equal(cotizacion.plazas, 1);
  assert.equal(cotizacion.accesible, false);
  assert.equal(cotizacion.distanciaMetros, 1_500);
  assert.equal(cotizacion.duracionSegundos, 300);
  // 800 + 300 * 1,5 km + 50 * 5 min = 1500.
  assert.equal(cotizacion.importe, 1_500);
  assert.equal(cotizacion.moneda, 'ARS');
  assert.equal(cotizacion.reglaReparto, 'partes_iguales');
  assert.equal(cotizacion.versionParametros, 1);
  assert.deepEqual(cotizacion.desglose, {
    base: 800,
    porKm: 300,
    porMinuto: 50,
    porDistancia: 450,
    porTiempo: 250,
    subtotal: 1_500,
    minimo: 800,
    total: 1_500,
    kilometros: 1.5,
    minutos: 5,
    versionParametros: 1,
  });
  assert.equal(
    new Date(cotizacion.expiraEn).getTime() - new Date(cotizacion.creadoEn).getTime(),
    600_000,
  );

  // Se persiste en el repositorio de M7 con el dueño tomado del actor, no del cuerpo.
  const guardada = await app.repositorios.tarifas.buscarCotizacion(cotizacion.id);
  assert.ok(guardada, 'la cotización debe quedar persistida');
  assert.equal(guardada.usuarioId, pasajero.usuario.id);
  assert.equal(guardada.totalCentavos, 150_000);

  // Una cotización sin vehículo declarado es válida y se publica con `tipoVehiculo: null`.
  const sinVehiculo = await cotizar(app, pasajero.token, {
    origen: ORIGEN,
    destino: DESTINO,
  });
  assert.equal(sinVehiculo.estado, 201, JSON.stringify(sinVehiculo.cuerpo));
  assert.equal(sinVehiculo.cuerpo.cotizacion.tipoVehiculo, null);
  assert.equal(sinVehiculo.cuerpo.cotizacion.plazas, 1);
  assert.equal(sinVehiculo.cuerpo.cotizacion.accesible, false);
});

test('las rutas de tarifas exigen sesión y el rol correcto', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());

  const sinToken = [
    await peticion(app.baseUrl, '/tarifas/cotizaciones', {
      method: 'POST', body: DATOS_COTIZACION,
    }),
    await peticion(app.baseUrl, `/tarifas/cotizaciones/${randomUUID()}`),
    await peticion(app.baseUrl, '/admin/tarifas/parametros'),
    await peticion(app.baseUrl, '/admin/tarifas/parametros', {
      method: 'PUT', body: NUEVOS_PARAMETROS,
    }),
  ];
  for (const respuesta of sinToken) {
    assert.equal(respuesta.estado, 401);
    assert.equal(respuesta.cuerpo.error.codigo, 'TOKEN_REQUERIDO');
    assert.equal(respuesta.cuerpo.cotizacion, undefined);
    assert.equal(respuesta.cuerpo.parametros, undefined);
  }

  for (const rol of ['chofer', 'operador', 'administrador']) {
    const actor = await sesion(app, rol);
    const cotizacion = await cotizar(app, actor.token);
    assert.equal(cotizacion.estado, 403, `rol ${rol}`);
    assert.equal(cotizacion.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
    assert.equal(cotizacion.cuerpo.cotizacion, undefined);

    const lectura = await peticion(app.baseUrl, `/tarifas/cotizaciones/${randomUUID()}`, {
      token: actor.token,
    });
    assert.equal(lectura.estado, 403, `rol ${rol}`);
    assert.equal(lectura.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  }

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    const actor = await sesion(app, rol);
    for (const [metodo, body] of [['GET', undefined], ['PUT', NUEVOS_PARAMETROS]]) {
      const respuesta = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
        method: metodo, token: actor.token, body,
      });
      assert.equal(respuesta.estado, 403, `${rol} ${metodo}`);
      assert.equal(respuesta.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
      assert.equal(respuesta.cuerpo.parametros, undefined);
    }
  }

  const administrador = await sesion(app, 'administrador');
  const permitido = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    token: administrador.token,
  });
  assert.equal(permitido.estado, 200, JSON.stringify(permitido.cuerpo));
});

test('la cotización valida el cuerpo con strictObject y las reglas del dominio', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());
  const pasajero = await sesion(app, 'pasajero');

  const invalidos = [
    ['latitud fuera de rango', { ...DATOS_COTIZACION, origen: { ...ORIGEN, latitud: 91 } }],
    ['longitud fuera de rango', { ...DATOS_COTIZACION, destino: { ...DESTINO, longitud: 181 } }],
    ['latitud como texto', { ...DATOS_COTIZACION, origen: { ...ORIGEN, latitud: '-34.6' } }],
    ['sin destino', { origen: ORIGEN }],
    ['tipo de vehículo desconocido', { ...DATOS_COTIZACION, tipoVehiculo: 'camion' }],
    ['plazas cero', { ...DATOS_COTIZACION, plazas: 0 }],
    ['plazas siete', { ...DATOS_COTIZACION, plazas: 7 }],
    ['plazas fraccionarias', { ...DATOS_COTIZACION, plazas: 1.5 }],
    ['accesible no booleano', { ...DATOS_COTIZACION, accesible: 'si' }],
    ['campo desconocido', { ...DATOS_COTIZACION, moneda: 'USD' }],
    ['campo desconocido anidado', {
      ...DATOS_COTIZACION,
      origen: { ...ORIGEN, barrio: 'Monserrat' },
    }],
  ];

  for (const [nombre, body] of invalidos) {
    const respuesta = await cotizar(app, pasajero.token, body);
    assert.equal(respuesta.estado, 400, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
    assert.equal(respuesta.cuerpo.cotizacion, undefined, nombre);
  }

  const contaminado = JSON.parse(
    `{"origen":${JSON.stringify(ORIGEN)},"destino":${JSON.stringify(DESTINO)},`
      + '"__proto__":{"rol":"administrador"}}',
  );
  const contaminacion = await cotizar(app, pasajero.token, contaminado);
  assert.equal(contaminacion.estado, 400);
  assert.equal(contaminacion.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const conConstructor = await cotizar(app, pasajero.token, {
    ...DATOS_COTIZACION,
    constructor: { prototype: { rol: 'administrador' } },
  });
  assert.equal(conConstructor.estado, 400);
  assert.equal(conConstructor.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  // Reglas de negocio que Zod no puede expresar: el dominio responde por su propio código.
  const iguales = await cotizar(app, pasajero.token, {
    ...DATOS_COTIZACION,
    destino: { ...ORIGEN },
  });
  assert.equal(iguales.estado, 400);
  assert.equal(iguales.cuerpo.error.codigo, 'DATO_TARIFA_INVALIDO');

  const motoConDosPlazas = await cotizar(app, pasajero.token, {
    ...DATOS_COTIZACION,
    tipoVehiculo: 'moto',
    plazas: 2,
  });
  assert.equal(motoConDosPlazas.estado, 400);
  assert.equal(motoConDosPlazas.cuerpo.error.codigo, 'DATO_TARIFA_INVALIDO');
});

test('sin ServicioMapas la cotización responde 503 TARIFA_NO_DISPONIBLE', async (t) => {
  const app = await crearAppDePrueba({}, {
    servicioMapas: { async estimarRuta() { return {}; } },
  });
  t.after(() => app.cerrar());
  const pasajero = await sesion(app, 'pasajero');

  const respuesta = await cotizar(app, pasajero.token);
  assert.equal(respuesta.estado, 503);
  assert.equal(respuesta.cuerpo.error.codigo, 'TARIFA_NO_DISPONIBLE');
  assert.equal(respuesta.cuerpo.cotizacion, undefined);
});

test('GET /tarifas/cotizaciones solo devuelve la cotización a su dueño', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());
  const duenio = await sesion(app, 'pasajero');
  const otro = await sesion(app, 'pasajero');

  const creada = await cotizar(app, duenio.token);
  assert.equal(creada.estado, 201, JSON.stringify(creada.cuerpo));
  const id = creada.cuerpo.cotizacion.id;

  const propia = await peticion(app.baseUrl, `/tarifas/cotizaciones/${id}`, {
    token: duenio.token,
  });
  assert.equal(propia.estado, 200, JSON.stringify(propia.cuerpo));
  assert.equal(propia.cuerpo.cotizacion.id, id);
  assert.equal(propia.cuerpo.cotizacion.importe, 1_500);
  assert.equal(propia.cuerpo.cotizacion.expirada, false);
  assert.equal(propia.cuerpo.cotizacion.usuarioId, undefined);

  const ajena = await peticion(app.baseUrl, `/tarifas/cotizaciones/${id}`, {
    token: otro.token,
  });
  assert.equal(ajena.estado, 403);
  assert.equal(ajena.cuerpo.error.codigo, 'COTIZACION_AJENA');
  assert.equal(ajena.cuerpo.cotizacion, undefined);

  const inexistente = await peticion(app.baseUrl,
    `/tarifas/cotizaciones/${randomUUID()}`, { token: duenio.token });
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'COTIZACION_NO_ENCONTRADA');

  for (const idInvalido of ['abc', '123', encodeURIComponent("' OR 1=1 --")]) {
    const invalido = await peticion(app.baseUrl,
      `/tarifas/cotizaciones/${idInvalido}`, { token: duenio.token });
    assert.equal(invalido.estado, 400, idInvalido);
    assert.equal(invalido.cuerpo.error.codigo, 'DATOS_INVALIDOS', idInvalido);
    assert.equal(invalido.cuerpo.cotizacion, undefined);
  }
});

test('GET y PUT /admin/tarifas/parametros versionan los parámetros y cambian la tarifa', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());
  const administrador = await sesion(app, 'administrador');
  const pasajero = await sesion(app, 'pasajero');

  const antes = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    token: administrador.token,
  });
  assert.equal(antes.estado, 200, JSON.stringify(antes.cuerpo));
  const iniciales = antes.cuerpo.parametros;
  assert.equal(iniciales.version, 1);
  assert.equal(iniciales.moneda, 'ARS');
  assert.equal(iniciales.comisionPct, 20);
  assert.equal(iniciales.vigenteHasta, null);
  assert.deepEqual(iniciales.viaje, { base: 800, minimo: 800, porKm: 300, porMinuto: 50 });
  assert.deepEqual(iniciales.cargoCancelacion, { base: 500, porKm: 50, maximo: 3_000 });

  const cotizacionV1 = await cotizar(app, pasajero.token);
  assert.equal(cotizacionV1.estado, 201, JSON.stringify(cotizacionV1.cuerpo));
  assert.equal(cotizacionV1.cuerpo.cotizacion.importe, 1_500);
  assert.equal(cotizacionV1.cuerpo.cotizacion.versionParametros, 1);

  const cambio = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    method: 'PUT', token: administrador.token, body: NUEVOS_PARAMETROS,
  });
  assert.equal(cambio.estado, 200, JSON.stringify(cambio.cuerpo));
  const nuevos = cambio.cuerpo.parametros;
  assert.equal(nuevos.version, 2);
  assert.equal(nuevos.moneda, 'USD');
  assert.equal(nuevos.comisionPct, 15);
  assert.equal(nuevos.creadoPor, administrador.usuario.id);
  assert.notEqual(nuevos.id, iniciales.id);
  assert.deepEqual(nuevos.viaje, { base: 10, minimo: 10, porKm: 2.5, porMinuto: 0.25 });
  assert.deepEqual(nuevos.cargoCancelacion, { base: 3, porKm: 0.1, maximo: 40 });

  const despues = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    token: administrador.token,
  });
  assert.equal(despues.estado, 200);
  assert.equal(despues.cuerpo.parametros.version, 2);
  assert.equal(despues.cuerpo.parametros.id, nuevos.id);

  // 10 + 2,5 * 1,5 km + 0,25 * 5 min = 10 + 3,75 + 1,25 = 15.
  const cotizacionV2 = await cotizar(app, pasajero.token);
  assert.equal(cotizacionV2.estado, 201, JSON.stringify(cotizacionV2.cuerpo));
  const segunda = cotizacionV2.cuerpo.cotizacion;
  assert.equal(segunda.importe, 15);
  assert.equal(segunda.moneda, 'USD');
  assert.equal(segunda.versionParametros, 2);
  assert.equal(segunda.desglose.base, 10);
  assert.equal(segunda.desglose.minimo, 10);
  assert.equal(segunda.desglose.porDistancia, 3.75);
  assert.equal(segunda.desglose.porTiempo, 1.25);
  assert.equal(segunda.desglose.total, 15);

  const invalidos = [
    ['moneda en minúsculas', { ...NUEVOS_PARAMETROS, moneda: 'usd' }],
    ['moneda corta', { ...NUEVOS_PARAMETROS, moneda: 'AR' }],
    ['base negativa', {
      ...NUEVOS_PARAMETROS,
      viaje: { ...NUEVOS_PARAMETROS.viaje, base: -0.01 },
    }],
    ['porKm como texto', {
      ...NUEVOS_PARAMETROS,
      viaje: { ...NUEVOS_PARAMETROS.viaje, porKm: '2.5' },
    }],
    ['maximo cero', {
      ...NUEVOS_PARAMETROS,
      cargoCancelacion: { ...NUEVOS_PARAMETROS.cargoCancelacion, maximo: 0 },
    }],
    ['comisión mayor a 100', { ...NUEVOS_PARAMETROS, comisionPct: 101 }],
    ['sin cargo de cancelación', {
      moneda: 'USD', viaje: NUEVOS_PARAMETROS.viaje,
    }],
    ['campo desconocido', { ...NUEVOS_PARAMETROS, recargoNocturno: 10 }],
    ['campo desconocido anidado', {
      ...NUEVOS_PARAMETROS,
      viaje: { ...NUEVOS_PARAMETROS.viaje, porAsiento: 1 },
    }],
  ];

  for (const [nombre, body] of invalidos) {
    const respuesta = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
      method: 'PUT', token: administrador.token, body,
    });
    assert.equal(respuesta.estado, 400, nombre);
    assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS', nombre);
    assert.equal(respuesta.cuerpo.parametros, undefined, nombre);
  }

  const sinNuevaVersion = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    token: administrador.token,
  });
  assert.equal(sinNuevaVersion.estado, 200);
  assert.equal(sinNuevaVersion.cuerpo.parametros.version, 2);
});

test('la idempotencia no duplica cotizaciones ni versiones de parámetros', async (t) => {
  const app = await crearAppDePrueba({}, { servicioMapas: mapasFijos() });
  t.after(() => app.cerrar());
  const pasajero = await sesion(app, 'pasajero');
  const administrador = await sesion(app, 'administrador');

  const claveCotizacion = `cotizacion-${randomUUID()}`;
  const primera = await peticion(app.baseUrl, '/tarifas/cotizaciones', {
    method: 'POST', token: pasajero.token, body: DATOS_COTIZACION,
    headers: { 'idempotency-key': claveCotizacion },
  });
  assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));
  assert.equal(primera.encabezados.get('idempotent-replayed'), null);

  const segunda = await peticion(app.baseUrl, '/tarifas/cotizaciones', {
    method: 'POST', token: pasajero.token, body: DATOS_COTIZACION,
    headers: { 'idempotency-key': claveCotizacion },
  });
  assert.equal(segunda.estado, 201);
  assert.equal(segunda.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(segunda.cuerpo, primera.cuerpo);
  assert.ok(await app.repositorios.tarifas.buscarCotizacion(
    primera.cuerpo.cotizacion.id,
  ));

  const cuerpoDistinto = await peticion(app.baseUrl, '/tarifas/cotizaciones', {
    method: 'POST', token: pasajero.token,
    body: { ...DATOS_COTIZACION, plazas: 2 },
    headers: { 'idempotency-key': claveCotizacion },
  });
  assert.equal(cuerpoDistinto.estado, 409);
  assert.equal(cuerpoDistinto.cuerpo.error.codigo, 'CLAVE_IDEMPOTENCIA_REUTILIZADA');

  const claveInvalida = await peticion(app.baseUrl, '/tarifas/cotizaciones', {
    method: 'POST', token: pasajero.token, body: DATOS_COTIZACION,
    headers: { 'idempotency-key': 'clave con espacios' },
  });
  assert.equal(claveInvalida.estado, 400);
  assert.equal(claveInvalida.cuerpo.error.codigo, 'CLAVE_IDEMPOTENCIA_INVALIDA');

  const claveParametros = `parametros-${randomUUID()}`;
  const primerCambio = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    method: 'PUT', token: administrador.token, body: NUEVOS_PARAMETROS,
    headers: { 'idempotency-key': claveParametros },
  });
  assert.equal(primerCambio.estado, 200, JSON.stringify(primerCambio.cuerpo));
  assert.equal(primerCambio.cuerpo.parametros.version, 2);
  assert.equal(primerCambio.encabezados.get('idempotent-replayed'), null);

  const cambioRepetido = await peticion(app.baseUrl, '/admin/tarifas/parametros', {
    method: 'PUT', token: administrador.token, body: NUEVOS_PARAMETROS,
    headers: { 'idempotency-key': claveParametros },
  });
  assert.equal(cambioRepetido.estado, 200);
  assert.equal(cambioRepetido.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(cambioRepetido.cuerpo, primerCambio.cuerpo);

  const vigentes = await app.repositorios.tarifas.obtenerVigentes();
  assert.equal(vigentes.version, 2);
});
