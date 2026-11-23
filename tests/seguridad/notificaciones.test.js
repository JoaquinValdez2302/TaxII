import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion, registrarYEntrar } from '../ayudas/app.js';
import { sesionOperador } from '../ayudas/viajes.js';
import {
  Comprobante, Notificacion, Ticket,
} from '../../src/dominio/notificaciones/modelos.js';

/**
 * Seguridad de la capa HTTP de M8: acceso cruzado entre usuarios, escalada de rol, rechazo de
 * contaminación de prototipo y de campos desconocidos, e identificadores mal formados. Los
 * recursos se siembran por el repositorio en memoria para no depender del flujo completo del
 * viaje; la autorización que se ejercita es la de los casos de uso, tal como la sirve HTTP.
 */

function instante() {
  return new Date('2026-11-22T12:00:00.000Z');
}

async function dosPasajeros(app) {
  const pasajeroA = await registrarYEntrar(app, {
    email: `m8-a-${randomUUID()}@test.local`, rol: 'pasajero',
  });
  const pasajeroB = await registrarYEntrar(app, {
    email: `m8-b-${randomUUID()}@test.local`, rol: 'pasajero',
  });
  return { pasajeroA, pasajeroB };
}

test('M8: una notificación, un comprobante y un ticket ajenos responden 403', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { pasajeroA, pasajeroB } = await dosPasajeros(app);

  // Notificación de A.
  const notificacion = new Notificacion({
    id: randomUUID(),
    eventoId: randomUUID(),
    destinatarioUsuarioId: pasajeroA.usuario.id,
    tipo: 'VIAJE_CREADO',
    canal: 'email',
    estado: 'enviada',
    reintentos: 0,
    creadoEn: instante(),
    actualizadoEn: instante(),
    enviadoEn: instante(),
  });
  await app.repositorios.notificaciones.notificaciones.guardarNotificacion(notificacion);

  const notificacionAjena = await peticion(app.baseUrl, `/notificaciones/${notificacion.id}`, {
    token: pasajeroB.token,
  });
  assert.equal(notificacionAjena.estado, 403, JSON.stringify(notificacionAjena.cuerpo));
  assert.equal(notificacionAjena.cuerpo.error.codigo, 'NOTIFICACION_AJENA');

  const notificacionPropia = await peticion(app.baseUrl, `/notificaciones/${notificacion.id}`, {
    token: pasajeroA.token,
  });
  assert.equal(notificacionPropia.estado, 200);

  // Comprobante de A, con su PDF.
  const comprobante = new Comprobante({
    id: randomUUID(),
    referenciaTipo: 'VIAJE',
    referenciaId: randomUUID(),
    usuarioId: pasajeroA.usuario.id,
    hashPdf: 'a'.repeat(64),
    creadoEn: instante(),
  });
  await app.repositorios.notificaciones.comprobantes.guardarComprobante({
    ...comprobante,
    pdfBytes: Buffer.from('%PDF-1.7 contenido de prueba'),
  });

  const comprobanteAjeno = await peticion(app.baseUrl,
    `/documentos/comprobantes/${comprobante.id}`, { token: pasajeroB.token });
  assert.equal(comprobanteAjeno.estado, 403, JSON.stringify(comprobanteAjeno.cuerpo));
  assert.equal(comprobanteAjeno.cuerpo.error.codigo, 'COMPROBANTE_AJENO');

  const comprobantePropio = await peticion(app.baseUrl,
    `/documentos/comprobantes/${comprobante.id}`, { token: pasajeroA.token });
  assert.equal(comprobantePropio.estado, 200);
  assert.equal(comprobantePropio.encabezados.get('content-type'), 'application/pdf');

  // Ticket general de A.
  const ticket = new Ticket({
    id: randomUUID(),
    referenciaTipo: 'general',
    referenciaId: null,
    motivo: 'CONSULTA',
    descripcion: 'Consulta sobre la aplicación.',
    estado: 'abierto',
    creadoPorUsuarioId: pasajeroA.usuario.id,
    asignadoAUsuarioId: null,
    creadoEn: instante(),
    actualizadoEn: instante(),
    cerradoEn: null,
  });
  await app.repositorios.notificaciones.tickets.guardarTicket(ticket);

  const ticketAjeno = await peticion(app.baseUrl, `/tickets/${ticket.id}`, {
    token: pasajeroB.token,
  });
  assert.equal(ticketAjeno.estado, 403, JSON.stringify(ticketAjeno.cuerpo));
  assert.equal(ticketAjeno.cuerpo.error.codigo, 'TICKET_AJENO');

  const ticketPropio = await peticion(app.baseUrl, `/tickets/${ticket.id}`, {
    token: pasajeroA.token,
  });
  assert.equal(ticketPropio.estado, 200);

  // Identificadores inexistentes responden 404 con el código del módulo.
  const sinNotificacion = await peticion(app.baseUrl, `/notificaciones/${randomUUID()}`, {
    token: pasajeroA.token,
  });
  assert.equal(sinNotificacion.estado, 404);
  assert.equal(sinNotificacion.cuerpo.error.codigo, 'NOTIFICACION_NO_ENCONTRADA');

  const sinComprobante = await peticion(app.baseUrl, `/documentos/comprobantes/${randomUUID()}`, {
    token: pasajeroA.token,
  });
  assert.equal(sinComprobante.estado, 404);
  assert.equal(sinComprobante.cuerpo.error.codigo, 'COMPROBANTE_NO_DISPONIBLE');

  const sinTicket = await peticion(app.baseUrl, `/tickets/${randomUUID()}`, {
    token: pasajeroA.token,
  });
  assert.equal(sinTicket.estado, 404);
  assert.equal(sinTicket.cuerpo.error.codigo, 'TICKET_NO_ENCONTRADO');
});

test('M8: sólo el personal mueve el estado de un ticket y el dueño sigue viéndolo', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { pasajeroA } = await dosPasajeros(app);
  const ticket = new Ticket({
    id: randomUUID(),
    referenciaTipo: 'general',
    referenciaId: null,
    motivo: 'OTRO',
    descripcion: 'Ticket de la prueba de escalada.',
    estado: 'abierto',
    creadoPorUsuarioId: pasajeroA.usuario.id,
    asignadoAUsuarioId: null,
    creadoEn: instante(),
    actualizadoEn: instante(),
    cerradoEn: null,
  });
  await app.repositorios.notificaciones.tickets.guardarTicket(ticket);

  // El dueño no puede transicionar aunque el ticket sea suyo: el endpoint es del personal.
  const indebido = await peticion(app.baseUrl, `/tickets/${ticket.id}/estado`, {
    method: 'PATCH', token: pasajeroA.token, body: { transicion: 'atender' },
  });
  assert.equal(indebido.estado, 403, JSON.stringify(indebido.cuerpo));
  assert.equal(indebido.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  const detalle = await peticion(app.baseUrl, `/tickets/${ticket.id}`, {
    token: pasajeroA.token,
  });
  assert.equal(detalle.estado, 200);
  assert.equal(detalle.cuerpo.ticket.estado, 'abierto', 'el rechazo no movió el estado');
});

test('M8: la validación rechaza contaminación de prototipo, campos desconocidos y UUID inválidos',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const { pasajeroA } = await dosPasajeros(app);
    const operador = await sesionOperador(app);

    // Contaminación de prototipo en la apertura del ticket.
    const contaminado = await peticion(app.baseUrl, '/tickets', {
      method: 'POST', token: pasajeroA.token,
      body: JSON.parse('{"referenciaTipo":"general","motivo":"OTRO",' +
        '"descripcion":"texto válido","__proto__":{"administrador":true}}'),
    });
    assert.equal(contaminado.estado, 400, JSON.stringify(contaminado.cuerpo));
    assert.equal(contaminado.cuerpo.error.codigo, 'DATOS_INVALIDOS');

    // Y en la transición del ticket.
    const transicionContaminada = await peticion(app.baseUrl, `/tickets/${randomUUID()}/estado`, {
      method: 'PATCH', token: operador.token,
      body: JSON.parse('{"transicion":"atender","__proto__":{"administrador":true}}'),
    });
    assert.equal(transicionContaminada.estado, 400, JSON.stringify(transicionContaminada.cuerpo));
    assert.equal(transicionContaminada.cuerpo.error.codigo, 'DATOS_INVALIDOS');

    // Campos desconocidos: strictObject los rechaza, no los ignora.
    const desconocido = await peticion(app.baseUrl, '/tickets', {
      method: 'POST', token: pasajeroA.token,
      body: {
        referenciaTipo: 'general', motivo: 'OTRO', descripcion: 'texto válido',
        asignadoAUsuarioId: randomUUID(),
      },
    });
    assert.equal(desconocido.estado, 400);
    assert.equal(desconocido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

    // La referencia a un viaje exige su identificador.
    const sinReferencia = await peticion(app.baseUrl, '/tickets', {
      method: 'POST', token: pasajeroA.token,
      body: { referenciaTipo: 'viaje', motivo: 'OTRO', descripcion: 'texto válido' },
    });
    assert.equal(sinReferencia.estado, 400);
    assert.equal(sinReferencia.cuerpo.error.codigo, 'DATOS_INVALIDOS');

    // Descripción fuera del rango 1..1000.
    const excedida = await peticion(app.baseUrl, '/tickets', {
      method: 'POST', token: pasajeroA.token,
      body: {
        referenciaTipo: 'general', motivo: 'OTRO', descripcion: 'x'.repeat(1001),
      },
    });
    assert.equal(excedida.estado, 400);
    assert.equal(excedida.cuerpo.error.codigo, 'DATOS_INVALIDOS');

    // UUID mal formados en las tres familias y en el parámetro de viaje.
    for (const ruta of [
      ['GET', '/notificaciones/no-es-uuid'],
      ['GET', '/documentos/comprobantes/no-es-uuid'],
      ['GET', '/tickets/no-es-uuid'],
      ['PATCH', '/tickets/no-es-uuid/estado'],
      ['POST', '/documentos/qr/viajes/no-es-uuid'],
      ['POST', '/documentos/comprobantes/viajes/no-es-uuid'],
    ]) {
      const [method, camino] = ruta;
      const token = camino.startsWith('/tickets') && method === 'PATCH'
        ? operador.token
        : pasajeroA.token;
      const respuesta = await peticion(app.baseUrl, camino, { method, token });
      assert.equal(respuesta.estado, 400, `${method} ${camino}: ${JSON.stringify(respuesta.cuerpo)}`);
      assert.equal(respuesta.cuerpo.error.codigo, 'DATOS_INVALIDOS');
    }

    // Sin autenticación, 401.
    const sinToken = await peticion(app.baseUrl, '/notificaciones');
    assert.equal(sinToken.estado, 401);
  });
