import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearPool } from '../../src/infra/db/pool.js';
import { aplicarMigraciones } from '../../src/infra/db/migraciones.js';
import { crearRepositoriosNotificacionesPg } from '../../src/infra/db/notificaciones/repositorioNotificacionesPg.js';
import { Notificacion, Ticket } from '../../src/dominio/notificaciones/modelos.js';

try { process.loadEnvFile('.env'); } catch { /* Sin configuración no se prueba PostgreSQL. */ }

/**
 * Pruebas del repositorio de M8 contra PostgreSQL (sin HTTP ni usuarios: son garantías del
 * motor). Verifican lo que la memoria no puede prometer: la unicidad de las claves de
 * negocio, el `numero` monótono de los intentos concurrentes y la transición condicional de
 * tickets. Sin `DATABASE_URL` se omiten.
 */

const DATABASE_URL = process.env.DATABASE_URL;

let pool;
let repositorios;
let disponible = false;
const idsCreados = { notificaciones: new Set(), eventos: new Set(), comprobantes: new Set(), qrs: new Set(), tickets: new Set() };

async function limpiar() {
  if (!pool) return;
  for (const id of idsCreados.notificaciones) {
    await pool.query('DELETE FROM notificaciones.notificaciones WHERE id = $1', [id]).catch(() => {});
  }
  for (const id of idsCreados.comprobantes) {
    await pool.query('DELETE FROM notificaciones.comprobantes WHERE id = $1', [id]).catch(() => {});
  }
  for (const id of idsCreados.qrs) {
    await pool.query('DELETE FROM notificaciones.qrs WHERE id = $1', [id]).catch(() => {});
  }
  for (const id of idsCreados.tickets) {
    await pool.query('DELETE FROM notificaciones.tickets WHERE id = $1', [id]).catch(() => {});
  }
  for (const id of idsCreados.eventos) {
    await pool.query('DELETE FROM notificaciones.eventos_procesados WHERE evento_id = $1', [id]).catch(() => {});
  }
}

function notificacionDePrueba({ estado = 'pendiente', actualizadoEn = null, creadoEn = null } = {}) {
  const instante = creadoEn ?? new Date('2026-11-22T12:00:00.000Z');
  return new Notificacion({
    id: randomUUID(),
    eventoId: randomUUID(),
    destinatarioUsuarioId: randomUUID(),
    tipo: 'VIAJE_CREADO',
    canal: 'email',
    estado,
    reintentos: 0,
    creadoEn: instante,
    actualizadoEn: actualizadoEn ?? instante,
    enviadoEn: null,
  });
}

before(async () => {
  if (!DATABASE_URL) return;
  try {
    pool = crearPool({ DATABASE_URL });
    await aplicarMigraciones(pool, { registrar: () => {} });
    repositorios = crearRepositoriosNotificacionesPg(pool);
    await limpiar();
    disponible = true;
  } catch (error) {
    console.error(`Pruebas M8/PostgreSQL omitidas: ${error.message}`);
    await pool?.end().catch(() => {});
    pool = null;
  }
});

after(async () => {
  if (!pool) return;
  await limpiar();
  await pool.end();
});

test('guardarNotificacion deduplica por evento, destinatario y tipo', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const notificacion = notificacionDePrueba();
  idsCreados.notificaciones.add(notificacion.id);

  const guardada = await repositorios.notificaciones.guardarNotificacion(notificacion);
  assert.ok(guardada);
  assert.equal(guardada.id, notificacion.id);

  // Misma clave de negocio: el redelivery devuelve null y no duplica.
  const repetida = new Notificacion({ ...notificacion, id: randomUUID() });
  assert.equal(await repositorios.notificaciones.guardarNotificacion(repetida), null);

  // Otro destinatario con el mismo evento sí inserta.
  const otra = new Notificacion({
    ...notificacion,
    id: randomUUID(),
    destinatarioUsuarioId: randomUUID(),
  });
  idsCreados.notificaciones.add(otra.id);
  assert.ok(await repositorios.notificaciones.guardarNotificacion(otra));

  const listadas = await repositorios.notificaciones.listarNotificaciones({
    destinatarioUsuarioId: notificacion.destinatarioUsuarioId,
    limite: 10,
  });
  assert.equal(listadas.length, 1);
});

test('los intentos concurrentes reciben números únicos de 1 a N', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const notificacion = notificacionDePrueba();
  idsCreados.notificaciones.add(notificacion.id);
  await repositorios.notificaciones.guardarNotificacion(notificacion);

  const cantidad = 10;
  const instante = new Date('2026-11-22T12:01:00.000Z');
  const resultados = await Promise.all(
    Array.from({ length: cantidad }, () => repositorios.notificaciones.registrarIntento({
      notificacionId: notificacion.id,
      estado: 'fallido',
      errorCodigo: 'ENVIO_FALLIDO',
      creadoEn: instante,
    })),
  );

  const numeros = resultados.map((intento) => intento.numero).sort((a, b) => a - b);
  assert.deepEqual(numeros, Array.from({ length: cantidad }, (_, indice) => indice + 1));

  // La base coincide con los intentos registrados.
  const { rows } = await pool.query(
    `SELECT numero FROM notificaciones.intentos_notificacion
      WHERE notificacion_id = $1 ORDER BY numero ASC`,
    [notificacion.id],
  );
  assert.deepEqual(rows.map((fila) => fila.numero), numeros);
});

test('marcarEnviada y marcarFallida actualizan el estado y los reintentos', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const notificacion = notificacionDePrueba();
  idsCreados.notificaciones.add(notificacion.id);
  await repositorios.notificaciones.guardarNotificacion(notificacion);

  const enviada = await repositorios.notificaciones.marcarEnviada({
    notificacionId: notificacion.id,
    enviadoEn: new Date('2026-11-22T12:02:00.000Z'),
    actualizadoEn: new Date('2026-11-22T12:02:00.000Z'),
  });
  assert.equal(enviada.estado, 'enviada');
  assert.ok(enviada.enviadoEn);

  const fallida = await repositorios.notificaciones.marcarFallida({
    notificacionId: notificacion.id,
    errorCodigo: 'ENVIO_FALLIDO',
    actualizadoEn: new Date('2026-11-22T12:03:00.000Z'),
  });
  assert.equal(fallida.estado, 'fallida');
  assert.equal(fallida.reintentos, 1);

  assert.equal(
    await repositorios.notificaciones.marcarEnviada({
      notificacionId: randomUUID(),
      enviadoEn: new Date(),
      actualizadoEn: new Date(),
    }),
    null,
  );
});

test('listarParaReintentar respeta el backoff exponencial y el máximo de reintentos', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const base = new Date('2026-11-22T10:00:00.000Z');
  const baseMs = 60_000;
  const maximo = 3;

  const conUnIntento = notificacionDePrueba({ creadoEn: base });
  const conDosIntentos = notificacionDePrueba({ creadoEn: base });
  const agotada = notificacionDePrueba({ creadoEn: base });
  for (const n of [conUnIntento, conDosIntentos, agotada]) {
    idsCreados.notificaciones.add(n.id);
    await repositorios.notificaciones.guardarNotificacion(n);
  }

  // conUnIntento: reintentos 1 → espera base * 2^1 = 120 s desde actualizadoEn.
  await repositorios.notificaciones.marcarFallida({
    notificacionId: conUnIntento.id, errorCodigo: 'E', actualizadoEn: base,
  });
  // conDosIntentos: reintentos 2 → espera base * 2^2 = 240 s.
  await repositorios.notificaciones.marcarFallida({
    notificacionId: conDosIntentos.id, errorCodigo: 'E', actualizadoEn: base,
  });
  await repositorios.notificaciones.marcarFallida({
    notificacionId: conDosIntentos.id, errorCodigo: 'E', actualizadoEn: base,
  });
  // agotada: reintentos = maximo → nunca vuelve a la pasada.
  for (let i = 0; i < maximo; i += 1) {
    await repositorios.notificaciones.marcarFallida({
      notificacionId: agotada.id, errorCodigo: 'E', actualizadoEn: base,
    });
  }

  const antes = await repositorios.notificaciones.listarParaReintentar({
    ahora: new Date(base.getTime() + 119_999),
    baseMs,
    maximo,
    limite: 10,
  });
  assert.equal(antes.length, 0);

  const aLos120 = await repositorios.notificaciones.listarParaReintentar({
    ahora: new Date(base.getTime() + 120_000),
    baseMs,
    maximo,
    limite: 10,
  });
  const ids120 = aLos120.map((n) => n.id).sort();
  assert.deepEqual(ids120, [conUnIntento.id].sort(), 'sólo la que cumplió su backoff');

  const aLos240 = await repositorios.notificaciones.listarParaReintentar({
    ahora: new Date(base.getTime() + 240_000),
    baseMs,
    maximo,
    limite: 10,
  });
  const ids240 = aLos240.map((n) => n.id).sort();
  assert.deepEqual(ids240, [conUnIntento.id, conDosIntentos.id].sort(),
    'la agotada nunca vuelve aunque venció su plazo');
});

test('los comprobantes deduplican por referencia y entregan el PDF original', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const referenciaId = randomUUID();
  const usuarioId = randomUUID();
  const pdf = Buffer.from('contenido-binario-del-pdf');
  const hashPdf = 'c'.repeat(64);

  const guardado = await repositorios.comprobantes.guardarComprobante({
    id: randomUUID(),
    referenciaTipo: 'VIAJE',
    referenciaId,
    usuarioId,
    pdfBytes: pdf,
    hashPdf,
    creadoEn: new Date('2026-11-22T12:00:00.000Z'),
  });
  idsCreados.comprobantes.add(guardado.id);
  assert.ok(guardado);
  assert.equal(guardado.hashPdf, hashPdf);

  // Misma (tipo, referencia, usuario): null, sin duplicar.
  assert.equal(await repositorios.comprobantes.guardarComprobante({
    id: randomUUID(),
    referenciaTipo: 'VIAJE',
    referenciaId,
    usuarioId,
    pdfBytes: Buffer.from('otro-pdf'),
    hashPdf: 'd'.repeat(64),
    creadoEn: new Date(),
  }), null);

  // La búsqueda por referencia devuelve los metadatos sin leer el PDF.
  const existente = await repositorios.comprobantes.buscarPorReferencia({
    referenciaTipo: 'VIAJE', referenciaId, usuarioId,
  });
  assert.equal(existente.id, guardado.id);

  // El PDF entregado es byte a byte el guardado.
  const leido = await repositorios.comprobantes.obtenerPdf(guardado.id);
  assert.deepEqual(leido, pdf);
  assert.equal(await repositorios.comprobantes.obtenerPdf(randomUUID()), null);

  const listados = await repositorios.comprobantes.listarComprobantes({ usuarioId, limite: 10 });
  assert.equal(listados.length, 1);
});

test('los tickets transicionan de forma condicional y conservan el historial', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const ticket = new Ticket({
    id: randomUUID(),
    referenciaTipo: 'general',
    referenciaId: null,
    motivo: 'CONSULTA',
    descripcion: 'Consulta de prueba contra PostgreSQL.',
    estado: 'abierto',
    creadoPorUsuarioId: randomUUID(),
    asignadoAUsuarioId: null,
    creadoEn: new Date('2026-11-22T12:00:00.000Z'),
    actualizadoEn: new Date('2026-11-22T12:00:00.000Z'),
    cerradoEn: null,
  });
  idsCreados.tickets.add(ticket.id);
  await repositorios.tickets.guardarTicket(ticket);

  // La transición condicional exige el estado esperado.
  const perdedor = await repositorios.tickets.actualizarEstado({
    ticketId: ticket.id,
    estadoEsperado: 'en_proceso',
    estadoNuevo: 'resuelto',
    asignadoAUsuarioId: null,
    cerradoEn: null,
    actualizadoEn: new Date(),
  });
  assert.equal(perdedor, null);

  const actorId = randomUUID();
  const atendido = await repositorios.tickets.actualizarEstado({
    ticketId: ticket.id,
    estadoEsperado: 'abierto',
    estadoNuevo: 'en_proceso',
    asignadoAUsuarioId: actorId,
    cerradoEn: null,
    actualizadoEn: new Date('2026-11-22T12:05:00.000Z'),
  });
  assert.equal(atendido.estado, 'en_proceso');
  assert.equal(atendido.asignadoAUsuarioId, actorId);

  // Dos transiciones simultáneas no pueden avanzar dos veces: la segunda pierde.
  const simultanea = await repositorios.tickets.actualizarEstado({
    ticketId: ticket.id,
    estadoEsperado: 'abierto',
    estadoNuevo: 'resuelto',
    asignadoAUsuarioId: null,
    cerradoEn: null,
    actualizadoEn: new Date(),
  });
  assert.equal(simultanea, null);

  await repositorios.tickets.guardarHistorial({
    ticketId: ticket.id,
    estadoAnterior: null,
    estadoNuevo: 'abierto',
    actorUsuarioId: ticket.creadoPorUsuarioId,
    creadoEn: ticket.creadoEn,
  });
  await repositorios.tickets.guardarHistorial({
    ticketId: ticket.id,
    estadoAnterior: 'abierto',
    estadoNuevo: 'en_proceso',
    actorUsuarioId: actorId,
    creadoEn: new Date('2026-11-22T12:05:00.000Z'),
  });

  const { rows } = await pool.query(
    `SELECT estado_anterior, estado_nuevo, actor_usuario_id
       FROM notificaciones.historial_tickets
      WHERE ticket_id = $1 ORDER BY creado_en ASC`,
    [ticket.id],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].estado_anterior, null);
  assert.deepEqual(
    rows.map((fila) => fila.estado_nuevo),
    ['abierto', 'en_proceso'],
  );

  const listados = await repositorios.tickets.listarTickets({ limite: 10 });
  assert.ok(listados.some((t) => t.id === ticket.id));
  const delCreador = await repositorios.tickets.listarTickets({
    usuarioId: ticket.creadoPorUsuarioId,
    limite: 10,
  });
  assert.equal(delCreador.length, 1);
});

test('los qrs se guardan con su referencia al token de M6', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const qr = {
    id: randomUUID(),
    viajeId: randomUUID(),
    tokenId: randomUUID(),
    expiraEn: new Date('2026-11-22T12:10:00.000Z'),
    creadoPor: randomUUID(),
    creadoEn: new Date('2026-11-22T12:00:00.000Z'),
  };
  idsCreados.qrs.add(qr.id);

  const guardado = await repositorios.qrs.guardarQr(qr);
  assert.equal(guardado.id, qr.id);
  assert.equal(guardado.tokenId, qr.tokenId);

  const { rows } = await pool.query(
    'SELECT viaje_id, token_id, creado_por FROM notificaciones.qrs WHERE id = $1',
    [qr.id],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].viaje_id, qr.viajeId);
  assert.equal(rows[0].token_id, qr.tokenId);
});

test('eventosProcesados deduplica por eventoId', async (t) => {
  if (!disponible) return t.skip('DATABASE_URL no disponible');

  const eventoId = randomUUID();
  idsCreados.eventos.add(eventoId);

  assert.equal(await repositorios.eventosProcesados.estaProcesado(eventoId), false);
  assert.equal(await repositorios.eventosProcesados.marcarProcesado({
    eventoId,
    tipo: 'viajes.viaje_creado',
    procesadoEn: new Date(),
  }), true);
  assert.equal(await repositorios.eventosProcesados.estaProcesado(eventoId), true);
  assert.equal(await repositorios.eventosProcesados.marcarProcesado({
    eventoId,
    tipo: 'viajes.viaje_creado',
    procesadoEn: new Date(),
  }), false);
});
