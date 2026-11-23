import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  iniciarViaje, sesionOperador, viajeAsignado,
} from '../ayudas/viajes.js';

/**
 * Capa HTTP de M8 (ADR 13). Recorre el viaje completo de M6, drena el outbox a mano con el
 * relay en memoria y verifica el contrato de notificaciones, documentos y soporte. El relay
 * queda detenido en `crearAppDePrueba` (igual que los demás trabajos), así que cada prueba lo
 * invoca explícitamente.
 */

// Pre-carga los paquetes que los adaptadores importan dinámicamente: su carga dentro de la
// pasada del relay tarda más que el `keepAliveTimeout` del servidor (5 s) y la conexión
// keep-alive reutilizada por la siguiente petición muere con ECONNRESET.
await Promise.all([import('pdf-lib'), import('qrcode')]);

/** Viaje completo: asignado → arribado → en curso → finalizado. */
async function viajeFinalizado(app) {
  const contexto = await viajeAsignado(app);
  await iniciarViaje(app, contexto);
  const fin = await peticion(app.baseUrl, `/viajes/${contexto.viaje.id}/finalizacion`, {
    method: 'POST', token: contexto.conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600 },
  });
  assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));
  return { ...contexto, viaje: fin.cuerpo.viaje };
}

test('M8: las notificaciones nacen del outbox, no se duplican y el reenvío es idempotente',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    // El arribo fallará en su primer envío para ejercitar después el reenvío manual.
    app.notificadorCanal.forzarFallo({ tipo: 'CONDUCTOR_ARRIBO' });

    const contexto = await viajeFinalizado(app);
    await app.relaysOutbox[0].ejecutar();

    // El pasajero recibe los cuatro hitos del viaje; el chofer, su finalización.
    const listado = await peticion(app.baseUrl, '/notificaciones', {
      token: contexto.cliente.token,
    });
    assert.equal(listado.estado, 200, JSON.stringify(listado.cuerpo));
    assert.equal(listado.cuerpo.notificaciones.length, 4);
    assert.deepEqual(
      [...listado.cuerpo.notificaciones.map((n) => n.tipo)].sort(),
      ['CONDUCTOR_ARRIBO', 'VIAJE_CREADO', 'VIAJE_FINALIZADO', 'VIAJE_INICIADO'],
    );

    const delConductor = await peticion(app.baseUrl, '/notificaciones', {
      token: contexto.conductor.token,
    });
    assert.equal(delConductor.cuerpo.notificaciones.length, 1);
    assert.equal(delConductor.cuerpo.notificaciones[0].tipo, 'VIAJE_FINALIZADO');

    // La notificación del arribo quedó fallida con su error registrado en el intento.
    const arribo = listado.cuerpo.notificaciones.find((n) => n.tipo === 'CONDUCTOR_ARRIBO');
    const finalizada = listado.cuerpo.notificaciones.find((n) => n.tipo === 'VIAJE_FINALIZADO');
    assert.equal(arribo.estado, 'fallida');
    assert.equal(arribo.reintentos, 1);
    assert.equal(finalizada.estado, 'enviada');

    // RF-8.6: seguimiento de entregas.
    const intentos = await peticion(app.baseUrl,
      `/notificaciones/${finalizada.id}/intentos`, { token: contexto.cliente.token });
    assert.equal(intentos.estado, 200, JSON.stringify(intentos.cuerpo));
    assert.equal(intentos.cuerpo.intentos.length, 1);
    assert.equal(intentos.cuerpo.intentos[0].estado, 'enviado');

    const intentosFallidos = await peticion(app.baseUrl,
      `/notificaciones/${arribo.id}/intentos`, { token: contexto.cliente.token });
    assert.equal(intentosFallidos.cuerpo.intentos[0].estado, 'fallido');
    assert.equal(intentosFallidos.cuerpo.intentos[0].errorCodigo, 'ENVIO_FALLIDO_SIMULADO');

    // Una segunda pasada del relay no duplica notificaciones ni intentos.
    await app.relaysOutbox[0].ejecutar();
    const deNuevo = await peticion(app.baseUrl, '/notificaciones', {
      token: contexto.cliente.token,
    });
    assert.equal(deNuevo.cuerpo.notificaciones.length, 4);
    const intentosDeNuevo = await peticion(app.baseUrl,
      `/notificaciones/${finalizada.id}/intentos`, { token: contexto.cliente.token });
    assert.equal(intentosDeNuevo.cuerpo.intentos.length, 1);

    // Reenvío manual de la fallida, idempotente por Idempotency-Key.
    app.notificadorCanal.quitarFallo({ tipo: 'CONDUCTOR_ARRIBO' });
    const clave = `reenvio-${randomUUID()}`;
    const reenviada = await peticion(app.baseUrl, `/notificaciones/${arribo.id}/reenviar`, {
      method: 'POST', token: contexto.cliente.token, headers: { 'idempotency-key': clave },
    });
    assert.equal(reenviada.estado, 200, JSON.stringify(reenviada.cuerpo));
    assert.equal(reenviada.cuerpo.notificacion.estado, 'enviada');

    const repetida = await peticion(app.baseUrl, `/notificaciones/${arribo.id}/reenviar`, {
      method: 'POST', token: contexto.cliente.token, headers: { 'idempotency-key': clave },
    });
    assert.equal(repetida.estado, 200);
    assert.equal(repetida.encabezados.get('idempotent-replayed'), 'true');
    assert.deepEqual(repetida.cuerpo, reenviada.cuerpo);

    // El replay no registró un segundo intento de envío: quedan el fallido y el enviado.
    const despuesDelReenvio = await peticion(app.baseUrl,
      `/notificaciones/${arribo.id}/intentos`, { token: contexto.cliente.token });
    assert.equal(despuesDelReenvio.cuerpo.intentos.length, 2);

    // Una notificación ya enviada no admite reenvío.
    const noReenviable = await peticion(app.baseUrl,
      `/notificaciones/${finalizada.id}/reenviar`, {
        method: 'POST', token: contexto.cliente.token,
      });
    assert.equal(noReenviable.estado, 409, JSON.stringify(noReenviable.cuerpo));
    assert.equal(noReenviable.cuerpo.error.codigo, 'NOTIFICACION_NO_REENVIABLE');
  });

test('M8: el QR se emite sin Idempotency-Key y cada llamada entrega un token nuevo',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const { cliente, viaje } = await viajeAsignado(app);
    const clave = `qr-${randomUUID()}`;

    const primera = await peticion(app.baseUrl, `/documentos/qr/viajes/${viaje.id}`, {
      method: 'POST', token: cliente.token, headers: { 'idempotency-key': clave },
    });
    assert.equal(primera.estado, 201, JSON.stringify(primera.cuerpo));
    assert.equal(primera.cuerpo.viajeId, viaje.id);
    assert.ok(primera.cuerpo.id);
    assert.ok(primera.cuerpo.tokenId);
    assert.ok(primera.cuerpo.expiraEn);
    assert.match(primera.cuerpo.qrDataUrl, /^data:image\/png;base64,/);

    // La respuesta publica la referencia al token de M6, nunca el token en claro.
    assert.deepEqual(
      Object.keys(primera.cuerpo).sort(),
      ['expiraEn', 'id', 'qrDataUrl', 'tokenId', 'viajeId'],
    );
    assert.ok(!JSON.stringify(primera.cuerpo).includes('token":'));

    // La misma Idempotency-Key no repite la respuesta: el QR es de un solo uso y cada
    // llamada emite uno nuevo (ADR 13, decisión 2), sin encabezado de replay.
    const segunda = await peticion(app.baseUrl, `/documentos/qr/viajes/${viaje.id}`, {
      method: 'POST', token: cliente.token, headers: { 'idempotency-key': clave },
    });
    assert.equal(segunda.estado, 201);
    assert.equal(segunda.encabezados.get('idempotent-replayed'), null);
    assert.notEqual(segunda.cuerpo.tokenId, primera.cuerpo.tokenId);
    assert.notEqual(segunda.cuerpo.qrDataUrl, primera.cuerpo.qrDataUrl);

    // M8 guarda la referencia, no el secreto.
    const guardados = app.repositorios.notificaciones.qrs.listar();
    assert.equal(guardados.length, 2);
    assert.ok(guardados.every((qr) => !Object.hasOwn(qr, 'token')));
    assert.equal(guardados[1].tokenId, segunda.cuerpo.tokenId);
    assert.equal(guardados[1].creadoPor, cliente.usuario.id);
  });

test('M8: el comprobante del viaje se genera una vez y el PDF se entrega como application/pdf',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const contexto = await viajeFinalizado(app);
    const clave = `comprobante-${randomUUID()}`;

    const generado = await peticion(app.baseUrl,
      `/documentos/comprobantes/viajes/${contexto.viaje.id}`, {
        method: 'POST', token: contexto.cliente.token, headers: { 'idempotency-key': clave },
      });
    assert.equal(generado.estado, 201, JSON.stringify(generado.cuerpo));
    assert.equal(generado.cuerpo.referenciaTipo, 'VIAJE');
    assert.equal(generado.cuerpo.referenciaId, contexto.viaje.id);
    assert.ok(generado.cuerpo.id);
    assert.ok(generado.cuerpo.creadoEn);

    const repetido = await peticion(app.baseUrl,
      `/documentos/comprobantes/viajes/${contexto.viaje.id}`, {
        method: 'POST', token: contexto.cliente.token, headers: { 'idempotency-key': clave },
      });
    assert.equal(repetido.estado, 201);
    assert.equal(repetido.encabezados.get('idempotent-replayed'), 'true');
    assert.deepEqual(repetido.cuerpo, generado.cuerpo);

    // RF-8.4/8.5: el PDF sale con Content-Type application/pdf, nunca como JSON.
    const pdf = await peticion(app.baseUrl, `/documentos/comprobantes/${generado.cuerpo.id}`, {
      token: contexto.cliente.token,
    });
    assert.equal(pdf.estado, 200);
    assert.equal(pdf.encabezados.get('content-type'), 'application/pdf');
    assert.match(pdf.cuerpo, /^%PDF-/);

    const listados = await peticion(app.baseUrl, '/documentos/comprobantes', {
      token: contexto.cliente.token,
    });
    assert.equal(listados.estado, 200, JSON.stringify(listados.cuerpo));
    assert.equal(listados.cuerpo.comprobantes.length, 1);
    assert.equal(listados.cuerpo.comprobantes[0].id, generado.cuerpo.id);
  });

test('M8: el pasajero abre un ticket de viaje y el personal lo atiende y resuelve', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const contexto = await viajeFinalizado(app);
  const operador = await sesionOperador(app);

  const claveAbrir = `ticket-abrir-${randomUUID()}`;
  const cuerpo = {
    referenciaTipo: 'viaje',
    referenciaId: contexto.viaje.id,
    motivo: 'PROBLEMA_VIAJE',
    descripcion: 'El conductor se desvió de la ruta acordada.',
  };
  const abierto = await peticion(app.baseUrl, '/tickets', {
    method: 'POST', token: contexto.cliente.token,
    headers: { 'idempotency-key': claveAbrir }, body: cuerpo,
  });
  assert.equal(abierto.estado, 201, JSON.stringify(abierto.cuerpo));
  assert.equal(abierto.cuerpo.ticket.estado, 'abierto');
  assert.equal(abierto.cuerpo.ticket.referenciaTipo, 'viaje');
  assert.equal(abierto.cuerpo.ticket.referenciaId, contexto.viaje.id);
  assert.equal(abierto.cuerpo.ticket.creadoPorUsuarioId, contexto.cliente.usuario.id);

  const repetido = await peticion(app.baseUrl, '/tickets', {
    method: 'POST', token: contexto.cliente.token,
    headers: { 'idempotency-key': claveAbrir }, body: cuerpo,
  });
  assert.equal(repetido.estado, 201);
  assert.equal(repetido.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(repetido.cuerpo, abierto.cuerpo);

  // El pasajero ve sólo los propios; el operador, todos.
  const propios = await peticion(app.baseUrl, '/tickets', { token: contexto.cliente.token });
  assert.equal(propios.cuerpo.tickets.length, 1);
  const delPersonal = await peticion(app.baseUrl, '/tickets', { token: operador.token });
  assert.ok(delPersonal.cuerpo.tickets.some((ticket) => ticket.id === abierto.cuerpo.ticket.id));

  // atender → en_proceso, con el operador asignado; resolver → resuelto.
  const claveAtender = `ticket-atender-${randomUUID()}`;
  const atendido = await peticion(app.baseUrl, `/tickets/${abierto.cuerpo.ticket.id}/estado`, {
    method: 'PATCH', token: operador.token,
    headers: { 'idempotency-key': claveAtender }, body: { transicion: 'atender' },
  });
  assert.equal(atendido.estado, 200, JSON.stringify(atendido.cuerpo));
  assert.equal(atendido.cuerpo.ticket.estado, 'en_proceso');
  assert.equal(atendido.cuerpo.ticket.asignadoAUsuarioId, operador.usuario.id);

  const claveResolver = `ticket-resolver-${randomUUID()}`;
  const resuelto = await peticion(app.baseUrl, `/tickets/${abierto.cuerpo.ticket.id}/estado`, {
    method: 'PATCH', token: operador.token,
    headers: { 'idempotency-key': claveResolver }, body: { transicion: 'resolver' },
  });
  assert.equal(resuelto.estado, 200, JSON.stringify(resuelto.cuerpo));
  assert.equal(resuelto.cuerpo.ticket.estado, 'resuelto');

  // La transición es idempotente por clave y rechaza avanzar dos veces.
  const rejugado = await peticion(app.baseUrl, `/tickets/${abierto.cuerpo.ticket.id}/estado`, {
    method: 'PATCH', token: operador.token,
    headers: { 'idempotency-key': claveResolver }, body: { transicion: 'resolver' },
  });
  assert.equal(rejugado.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(rejugado.cuerpo, resuelto.cuerpo);

  const doble = await peticion(app.baseUrl, `/tickets/${abierto.cuerpo.ticket.id}/estado`, {
    method: 'PATCH', token: operador.token, body: { transicion: 'resolver' },
  });
  assert.equal(doble.estado, 409, JSON.stringify(doble.cuerpo));
  assert.equal(doble.cuerpo.error.codigo, 'TRANSICION_TICKET_NO_PERMITIDA');

  // El pasajero no puede mover el estado: el endpoint es del personal de operación.
  const indebido = await peticion(app.baseUrl, `/tickets/${abierto.cuerpo.ticket.id}/estado`, {
    method: 'PATCH', token: contexto.cliente.token, body: { transicion: 'cerrar' },
  });
  assert.equal(indebido.estado, 403, JSON.stringify(indebido.cuerpo));
  assert.equal(indebido.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  // El dueño consulta su ticket cerrado de atención.
  const detalle = await peticion(app.baseUrl, `/tickets/${abierto.cuerpo.ticket.id}`, {
    token: contexto.cliente.token,
  });
  assert.equal(detalle.estado, 200, JSON.stringify(detalle.cuerpo));
  assert.equal(detalle.cuerpo.ticket.estado, 'resuelto');
});

test('M8: la paginación de notificaciones valida el límite y el cursor de instante', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const contexto = await viajeFinalizado(app);
  await app.relaysOutbox[0].ejecutar();

  const todas = await peticion(app.baseUrl, '/notificaciones', {
    token: contexto.cliente.token,
  });
  assert.equal(todas.estado, 200, JSON.stringify(todas.cuerpo));
  assert.equal(todas.cuerpo.notificaciones.length, 4);

  const conLimite = await peticion(app.baseUrl, '/notificaciones?limite=2', {
    token: contexto.cliente.token,
  });
  assert.equal(conLimite.estado, 200, JSON.stringify(conLimite.cuerpo));
  assert.equal(conLimite.cuerpo.notificaciones.length, 2);

  // `antesDe` es exclusivo: el resultado coincide con lo que la lista completa deja
  // estrictamente antes del instante del cursor (las notificaciones de una misma pasada del
  // relay pueden compartir milisegundo, así que la comparación es contra la lista real).
  const antesDe = conLimite.cuerpo.notificaciones[1].creadoEn;
  const paginado = await peticion(app.baseUrl,
    `/notificaciones?antesDe=${encodeURIComponent(antesDe)}`, {
      token: contexto.cliente.token,
    });
  assert.equal(paginado.estado, 200, JSON.stringify(paginado.cuerpo));
  const esperados = todas.cuerpo.notificaciones
    .filter((n) => n.creadoEn < antesDe)
    .map((n) => n.id)
    .sort();
  assert.deepEqual(paginado.cuerpo.notificaciones.map((n) => n.id).sort(), esperados);

  // Fronteras deterministas del cursor de instante.
  const todasConCursorFuturo = await peticion(app.baseUrl,
    '/notificaciones?antesDe=2099-01-01T00%3A00%3A00.000Z', {
      token: contexto.cliente.token,
    });
  assert.equal(todasConCursorFuturo.cuerpo.notificaciones.length, 4);

  const ningunaConCursorPasado = await peticion(app.baseUrl,
    '/notificaciones?antesDe=2000-01-01T00%3A00%3A00.000Z', {
      token: contexto.cliente.token,
    });
  assert.equal(ningunaConCursorPasado.cuerpo.notificaciones.length, 0);

  const limiteInvalido = await peticion(app.baseUrl, '/notificaciones?limite=1000', {
    token: contexto.cliente.token,
  });
  assert.equal(limiteInvalido.estado, 400);
  assert.equal(limiteInvalido.cuerpo.error.codigo, 'DATOS_INVALIDOS');
});
