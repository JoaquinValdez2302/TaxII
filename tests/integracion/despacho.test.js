import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion, registrarYEntrar,
} from '../ayudas/app.js';

const ORIGEN = { latitud: -34.6037, longitud: -58.3816 };
const DESTINO = { latitud: -34.5889, longitud: -58.3930 };
const documento = { referencia: 'archivo-externo-sin-datos-personales', venceEn: '2090-12-31' };

function patenteUnica() {
  return `AB${String(randomUUID()).replace(/\D/g, '').slice(0, 5).padEnd(5, '0')}`;
}

async function sesionAdministrador(app) {
  const admin = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `admin-${randomUUID()}@test.local`, rol: 'administrador',
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: admin.email, contrasena: 'Password123!' },
  });
  return { token: login.cuerpo.tokens.acceso, usuario: login.cuerpo.usuario };
}

async function sesionOperador(app) {
  const operador = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `operador-${randomUUID()}@test.local`, rol: 'operador',
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: operador.email, contrasena: 'Password123!' },
  });
  return { token: login.cuerpo.tokens.acceso, usuario: login.cuerpo.usuario };
}

/** Deja a un conductor habilitado, disponible y con posición vigente en el origen. */
async function conductorListo(app, adminToken, posicion = ORIGEN) {
  const sesion = await registrarYEntrar(app, {
    email: `chofer-${randomUUID()}@test.local`, rol: 'chofer',
  });

  const perfil = await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: sesion.token, body: { telefono: '+54 11 1234-5678' },
  });
  assert.equal(perfil.estado, 200);

  const vehiculo = await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: sesion.token,
    body: {
      tipo: 'auto', patente: patenteUnica(), marca: 'Toyota', modelo: 'Etios',
      anio: 2020, capacidadPasajeros: 4, accesible: false,
    },
  });
  assert.equal(vehiculo.estado, 201);
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;

  await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: sesion.token, body: documento,
  });
  for (const tipo of ['seguro', 'cedula']) {
    const respuesta = await peticion(app.baseUrl,
      `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
        method: 'PUT', token: sesion.token, body: documento,
      });
    assert.equal(respuesta.estado, 200);
  }

  const habilitarConductor = await peticion(app.baseUrl,
    `/conductores/${sesion.usuario.id}/habilitacion`, {
      method: 'PATCH', token: adminToken,
      body: { estado: 'habilitado', motivo: 'Documentación verificada' },
    });
  assert.equal(habilitarConductor.estado, 200);

  const habilitarVehiculo = await peticion(app.baseUrl,
    `/conductores/vehiculos/${vehiculoId}/habilitacion`, {
      method: 'PATCH', token: adminToken,
      body: { estado: 'habilitado', motivo: 'Documentación verificada' },
    });
  assert.equal(habilitarVehiculo.estado, 200);

  const disponibilidad = await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: sesion.token,
    body: { conectado: true, disponible: true, vehiculoId },
  });
  assert.equal(disponibilidad.estado, 200);

  const ubicacion = await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: sesion.token,
    body: { latitud: posicion.latitud, longitud: posicion.longitud, exactitudMetros: 5 },
  });
  assert.equal(ubicacion.estado, 200);

  return { ...sesion, vehiculoId };
}

async function solicitar(app, token, cuerpo = {}) {
  return peticion(app.baseUrl, '/despacho/solicitudes', {
    method: 'POST', token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 2, ...cuerpo },
  });
}

test('flujo M5: solicitud, oferta, aceptación y asignación única visible por ambas partes',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const admin = await sesionAdministrador(app);
    const chofer = await conductorListo(app, admin.token);
    const pasajero = await registrarYEntrar(app, {
      email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
    });

    const estimacion = await peticion(app.baseUrl, '/despacho/estimaciones', {
      method: 'POST', token: pasajero.token, body: { origen: ORIGEN, destino: DESTINO },
    });
    assert.equal(estimacion.estado, 200);
    assert.ok(estimacion.cuerpo.estimacion.distanciaMetros > 0);
    assert.ok(estimacion.cuerpo.estimacion.duracionSegundos > 0);

    const solicitud = await solicitar(app, pasajero.token);
    assert.equal(solicitud.estado, 201);
    assert.equal(solicitud.cuerpo.solicitud.estado, 'buscando');
    assert.equal(solicitud.cuerpo.ofertasEmitidas, 1);
    const solicitudId = solicitud.cuerpo.solicitud.id;

    const ofertas = await peticion(app.baseUrl, '/despacho/ofertas/me', { token: chofer.token });
    assert.equal(ofertas.estado, 200);
    assert.equal(ofertas.cuerpo.ofertas.length, 1);
    const oferta = ofertas.cuerpo.ofertas[0];
    assert.equal(oferta.solicitudId, solicitudId);
    assert.equal(oferta.vehiculoId, chofer.vehiculoId);

    const aceptacion = await peticion(app.baseUrl, `/despacho/ofertas/${oferta.id}/respuesta`, {
      method: 'POST', token: chofer.token, body: { decision: 'aceptada' },
    });
    assert.equal(aceptacion.estado, 200);
    assert.equal(aceptacion.cuerpo.solicitud.estado, 'asignada');
    assert.equal(aceptacion.cuerpo.solicitud.conductorUsuarioId, chofer.usuario.id);

    const vistaPasajero = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}`, {
      token: pasajero.token,
    });
    assert.equal(vistaPasajero.estado, 200);
    assert.equal(vistaPasajero.cuerpo.solicitud.estado, 'asignada');

    const vistaConductor = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}`, {
      token: chofer.token,
    });
    assert.equal(vistaConductor.estado, 200);

    const perfilConductor = await peticion(app.baseUrl, '/conductores/me', { token: chofer.token });
    assert.equal(perfilConductor.cuerpo.perfil.estadoOperativo, 'ocupado');
  });

test('M5: el conductor ocupado deja de aparecer como candidato cercano', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const admin = await sesionAdministrador(app);
  const operador = await sesionOperador(app);
  const chofer = await conductorListo(app, admin.token);
  const pasajero = await registrarYEntrar(app, {
    email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
  });

  const antes = await peticion(app.baseUrl,
    `/ubicaciones/cercanos?latitud=${ORIGEN.latitud}&longitud=${ORIGEN.longitud}`,
    { token: operador.token });
  assert.equal(antes.cuerpo.candidatos.length, 1);

  const solicitud = await solicitar(app, pasajero.token);
  const ofertas = await peticion(app.baseUrl, '/despacho/ofertas/me', { token: chofer.token });
  await peticion(app.baseUrl, `/despacho/ofertas/${ofertas.cuerpo.ofertas[0].id}/respuesta`, {
    method: 'POST', token: chofer.token, body: { decision: 'aceptada' },
  });
  assert.equal(solicitud.estado, 201);

  const despues = await peticion(app.baseUrl,
    `/ubicaciones/cercanos?latitud=${ORIGEN.latitud}&longitud=${ORIGEN.longitud}`,
    { token: operador.token });
  assert.equal(despues.cuerpo.candidatos.length, 0);
});

test('M5: el rechazo pasa la oferta al siguiente conductor', async (t) => {
  const app = await crearAppDePrueba({ DESPACHO_OFERTAS_SIMULTANEAS: '1' });
  t.after(() => app.cerrar());

  const admin = await sesionAdministrador(app);
  const primero = await conductorListo(app, admin.token, ORIGEN);
  const segundo = await conductorListo(app, admin.token, { latitud: -34.6040, longitud: -58.3820 });
  const pasajero = await registrarYEntrar(app, {
    email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
  });

  const solicitud = await solicitar(app, pasajero.token);
  assert.equal(solicitud.cuerpo.ofertasEmitidas, 1);

  const ofertasPrimero = await peticion(app.baseUrl, '/despacho/ofertas/me', {
    token: primero.token,
  });
  const ofertasSegundo = await peticion(app.baseUrl, '/despacho/ofertas/me', {
    token: segundo.token,
  });
  const conOferta = ofertasPrimero.cuerpo.ofertas.length === 1 ? primero : segundo;
  const sinOferta = conOferta === primero ? segundo : primero;
  const oferta = (conOferta === primero ? ofertasPrimero : ofertasSegundo).cuerpo.ofertas[0];

  const rechazo = await peticion(app.baseUrl, `/despacho/ofertas/${oferta.id}/respuesta`, {
    method: 'POST', token: conOferta.token, body: { decision: 'rechazada' },
  });
  assert.equal(rechazo.estado, 200);
  assert.equal(rechazo.cuerpo.oferta.estado, 'rechazada');

  const nuevas = await peticion(app.baseUrl, '/despacho/ofertas/me', { token: sinOferta.token });
  assert.equal(nuevas.cuerpo.ofertas.length, 1);
});

test('M5: sin conductores disponibles la solicitud nace sin ofertas', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const pasajero = await registrarYEntrar(app, {
    email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
  });

  const solicitud = await solicitar(app, pasajero.token);
  assert.equal(solicitud.estado, 201);
  assert.equal(solicitud.cuerpo.ofertasEmitidas, 0);
  assert.equal(solicitud.cuerpo.solicitud.estado, 'buscando');
});

test('M5: autorización por recurso y por rol en los endpoints de despacho', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const admin = await sesionAdministrador(app);
  const chofer = await conductorListo(app, admin.token);
  const pasajero = await registrarYEntrar(app, {
    email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
  });
  const intruso = await registrarYEntrar(app, {
    email: `intruso-${randomUUID()}@test.local`, rol: 'pasajero',
  });

  const solicitud = await solicitar(app, pasajero.token);
  const solicitudId = solicitud.cuerpo.solicitud.id;

  const choferSolicita = await solicitar(app, chofer.token);
  assert.equal(choferSolicita.estado, 403);
  assert.equal(choferSolicita.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  const ajena = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}`, {
    token: intruso.token,
  });
  assert.equal(ajena.estado, 403);
  assert.equal(ajena.cuerpo.error.codigo, 'SOLICITUD_AJENA');

  const cancelacionAjena = await peticion(app.baseUrl,
    `/despacho/solicitudes/${solicitudId}/cancelacion`, {
      method: 'POST', token: intruso.token, body: { motivo: 'No corresponde' },
    });
  assert.equal(cancelacionAjena.estado, 403);

  const reofertaDeCliente = await peticion(app.baseUrl,
    `/despacho/solicitudes/${solicitudId}/ofertas`, {
      method: 'POST', token: pasajero.token, body: {},
    });
  assert.equal(reofertaDeCliente.estado, 403);

  const inexistente = await peticion(app.baseUrl, `/despacho/solicitudes/${randomUUID()}`, {
    token: pasajero.token,
  });
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'SOLICITUD_NO_ENCONTRADA');
});

test('M5: la validación rechaza campos desconocidos y cuerpos mal formados', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const pasajero = await registrarYEntrar(app, {
    email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
  });

  const desconocido = await peticion(app.baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: pasajero.token,
    body: { origen: ORIGEN, destino: DESTINO, prioridad: 'alta' },
  });
  assert.equal(desconocido.estado, 400);
  assert.equal(desconocido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const contaminacion = await peticion(app.baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: pasajero.token,
    body: { origen: ORIGEN, destino: DESTINO, __proto__: { admin: true } },
  });
  assert.ok([201, 400].includes(contaminacion.estado));
  assert.equal({}.admin, undefined);
});

test('M5: el historial del cliente lista sus solicitudes y la cancelación queda registrada',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const pasajero = await registrarYEntrar(app, {
      email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
    });

    const solicitud = await solicitar(app, pasajero.token);
    const solicitudId = solicitud.cuerpo.solicitud.id;

    const cancelacion = await peticion(app.baseUrl,
      `/despacho/solicitudes/${solicitudId}/cancelacion`, {
        method: 'POST', token: pasajero.token, body: { motivo: 'Conseguí otro transporte' },
      });
    assert.equal(cancelacion.estado, 200);
    assert.equal(cancelacion.cuerpo.solicitud.estado, 'cancelada');

    const historial = await peticion(app.baseUrl, '/despacho/solicitudes/me', {
      token: pasajero.token,
    });
    assert.equal(historial.estado, 200);
    assert.equal(historial.cuerpo.solicitudes.length, 1);

    const eventos = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}/eventos`, {
      token: pasajero.token,
    });
    assert.equal(eventos.estado, 200);
    assert.ok(eventos.cuerpo.eventos.some((evento) => evento.tipo === 'solicitud_cancelada'));

    const segunda = await solicitar(app, pasajero.token);
    assert.equal(segunda.estado, 201);
  });

test('M5: activación desde reserva sólo para personal y con idempotencia por reserva',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const operador = await sesionOperador(app);
    const pasajero = await registrarYEntrar(app, {
      email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
    });
    const cuerpo = {
      origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1,
      reservaId: randomUUID(), clienteUsuarioId: pasajero.usuario.id,
    };

    const denegada = await peticion(app.baseUrl, '/despacho/solicitudes/desde-reserva', {
      method: 'POST', token: pasajero.token, body: cuerpo,
    });
    assert.equal(denegada.estado, 403);

    const primera = await peticion(app.baseUrl, '/despacho/solicitudes/desde-reserva', {
      method: 'POST', token: operador.token, body: cuerpo,
    });
    assert.equal(primera.estado, 201);
    assert.equal(primera.cuerpo.reutilizada, false);

    const segunda = await peticion(app.baseUrl, '/despacho/solicitudes/desde-reserva', {
      method: 'POST', token: operador.token, body: cuerpo,
    });
    assert.equal(segunda.estado, 201);
    assert.equal(segunda.cuerpo.reutilizada, true);
    assert.equal(segunda.cuerpo.solicitud.id, primera.cuerpo.solicitud.id);
  });
