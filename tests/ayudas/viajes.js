import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearUsuarioDirecto, peticion, registrarYEntrar } from './app.js';

export const ORIGEN = { latitud: -34.6037, longitud: -58.3816, direccion: 'Av. de Mayo 1370' };
export const DESTINO = { latitud: -34.5889, longitud: -58.3930, direccion: 'Av. Córdoba 1200' };
const DOCUMENTO = { referencia: 'archivo-externo-sin-datos-personales', venceEn: '2090-12-31' };

let contadorPatentes = 0;
function patenteUnica() {
  contadorPatentes += 1;
  return `VJ${String(contadorPatentes).padStart(5, '0')}`;
}

async function sesionPorRol(app, rol) {
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email: `${rol}-${randomUUID()}@test.local`, rol,
  });
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: usuario.email, contrasena: 'Password123!' },
  });
  return { usuario: login.cuerpo.usuario, token: login.cuerpo.tokens.acceso };
}

export const sesionAdministrador = (app) => sesionPorRol(app, 'administrador');
export const sesionOperador = (app) => sesionPorRol(app, 'operador');

export async function sesionPasajero(app) {
  return registrarYEntrar(app, {
    email: `pasajero-${randomUUID()}@test.local`, rol: 'pasajero',
  });
}

/** Conductor habilitado, disponible y con posición vigente sobre el origen. */
export async function conductorListo(app, adminToken, posicion = ORIGEN, { capacidadPasajeros = 4 } = {}) {
  const sesion = await registrarYEntrar(app, {
    email: `chofer-${randomUUID()}@test.local`, rol: 'chofer',
  });

  await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: sesion.token, body: { telefono: '+54 11 1234-5678' },
  });

  const vehiculo = await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST', token: sesion.token,
    body: {
      tipo: 'auto', patente: patenteUnica(), marca: 'Toyota', modelo: 'Etios',
      anio: 2020, capacidadPasajeros, accesible: false,
    },
  });
  assert.equal(vehiculo.estado, 201, JSON.stringify(vehiculo.cuerpo));
  const vehiculoId = vehiculo.cuerpo.vehiculo.id;

  await peticion(app.baseUrl, '/conductores/me/documentos/licencia', {
    method: 'PUT', token: sesion.token, body: DOCUMENTO,
  });
  for (const tipo of ['seguro', 'cedula']) {
    await peticion(app.baseUrl, `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`, {
      method: 'PUT', token: sesion.token, body: DOCUMENTO,
    });
  }

  await peticion(app.baseUrl, `/conductores/${sesion.usuario.id}/habilitacion`, {
    method: 'PATCH', token: adminToken,
    body: { estado: 'habilitado', motivo: 'Documentación verificada' },
  });
  await peticion(app.baseUrl, `/conductores/vehiculos/${vehiculoId}/habilitacion`, {
    method: 'PATCH', token: adminToken,
    body: { estado: 'habilitado', motivo: 'Documentación verificada' },
  });
  await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
    method: 'PUT', token: sesion.token,
    body: { conectado: true, disponible: true, vehiculoId },
  });
  await peticion(app.baseUrl, '/ubicaciones/conductores/me', {
    method: 'PUT', token: sesion.token,
    body: { latitud: posicion.latitud, longitud: posicion.longitud, exactitudMetros: 5 },
  });

  return { ...sesion, vehiculoId };
}

/** Lleva el flujo hasta tener un viaje recién abierto, en estado `asignado`. */
export async function viajeAsignado(app, { admin, pasajero, chofer } = {}) {
  const administrador = admin ?? await sesionAdministrador(app);
  const cliente = pasajero ?? await sesionPasajero(app);
  const conductor = chofer ?? await conductorListo(app, administrador.token);

  const solicitud = await peticion(app.baseUrl, '/despacho/solicitudes', {
    method: 'POST', token: cliente.token,
    body: { origen: ORIGEN, destino: DESTINO, tipoVehiculo: 'auto', plazas: 1 },
  });
  assert.equal(solicitud.estado, 201, JSON.stringify(solicitud.cuerpo));

  const ofertas = await peticion(app.baseUrl, '/despacho/ofertas/me', { token: conductor.token });
  assert.equal(ofertas.cuerpo.ofertas.length, 1, 'el conductor debe recibir una oferta');

  const aceptacion = await peticion(app.baseUrl,
    `/despacho/ofertas/${ofertas.cuerpo.ofertas[0].id}/respuesta`, {
      method: 'POST', token: conductor.token, body: { decision: 'aceptada' },
    });
  assert.equal(aceptacion.estado, 200, JSON.stringify(aceptacion.cuerpo));

  const viaje = await peticion(app.baseUrl, '/viajes', {
    method: 'POST', token: conductor.token,
    body: { solicitudId: solicitud.cuerpo.solicitud.id },
  });
  assert.equal(viaje.estado, 201, JSON.stringify(viaje.cuerpo));

  return {
    administrador,
    cliente,
    conductor,
    solicitudId: solicitud.cuerpo.solicitud.id,
    viaje: viaje.cuerpo.viaje,
  };
}

/** Emite el código con el cliente y arranca el viaje con el conductor. */
export async function iniciarViaje(app, { cliente, conductor, viaje }) {
  const arribo = await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });
  assert.equal(arribo.estado, 200, JSON.stringify(arribo.cuerpo));

  const codigo = await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: cliente.token,
  });
  assert.equal(codigo.estado, 201, JSON.stringify(codigo.cuerpo));

  const inicio = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
  });
  assert.equal(inicio.estado, 200, JSON.stringify(inicio.cuerpo));

  return { codigoVerificacion: codigo.cuerpo.codigoVerificacion, viaje: inicio.cuerpo.viaje };
}

/**
 * Lee un flujo SSE con `fetch`, porque la API exige el encabezado `Authorization` y
 * `EventSource` no puede enviarlo (ADR 8, decisión 5). Devuelve los eventos recibidos hasta
 * alcanzar `esperados` o agotar el tiempo.
 */
export async function leerEventos(baseUrl, ruta, { token, esperados, lastEventId, timeoutMs = 4_000 }) {
  const control = new AbortController();
  const encabezados = { authorization: `Bearer ${token}`, accept: 'text/event-stream' };
  if (lastEventId !== undefined) {
    encabezados['last-event-id'] = String(lastEventId);
  }

  const respuesta = await fetch(`${baseUrl}${ruta}`, {
    headers: encabezados,
    signal: control.signal,
  });

  if (respuesta.status !== 200) {
    const cuerpo = await respuesta.json().catch(() => null);
    control.abort();
    return { estado: respuesta.status, cuerpo, eventos: [] };
  }

  const eventos = [];
  const lector = respuesta.body.getReader();
  const decodificador = new TextDecoder();
  let pendiente = '';
  const limite = setTimeout(() => control.abort(), timeoutMs);

  try {
    while (eventos.length < esperados) {
      const { value, done } = await lector.read();
      if (done) break;
      pendiente += decodificador.decode(value, { stream: true });

      let corte = pendiente.indexOf('\n\n');
      while (corte !== -1) {
        const bloque = pendiente.slice(0, corte);
        pendiente = pendiente.slice(corte + 2);

        const evento = { id: null, tipo: null, datos: null };
        for (const linea of bloque.split('\n')) {
          if (linea.startsWith('id: ')) evento.id = Number(linea.slice(4));
          if (linea.startsWith('event: ')) evento.tipo = linea.slice(7);
          if (linea.startsWith('data: ')) evento.datos = JSON.parse(linea.slice(6));
        }
        if (evento.tipo) eventos.push(evento);
        corte = pendiente.indexOf('\n\n');
      }
    }
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  } finally {
    clearTimeout(limite);
    control.abort();
  }

  return {
    estado: 200,
    contentType: respuesta.headers.get('content-type'),
    eventos,
  };
}
