import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearConsumidorMemoria } from '../../../src/infra/mensajeria/consumidorMemoria.js';
import { crearPublicadorMemoria } from '../../../src/infra/mensajeria/publicadorMemoria.js';
import { crearRelayOutbox } from '../../../src/infra/mensajeria/relayOutbox.js';
import { crearRepositorioOutboxMemoria } from '../../../src/infra/mensajeria/repositorioOutboxMemoria.js';
import { crearRepositoriosNotificacionesMemoria } from '../../../src/infra/memoria/notificaciones/repositorioNotificacionesMemoria.js';
import { crearNotificadorMemoria } from '../../../src/infra/externos/notificaciones/notificadorMemoria.js';
import { crearServicioNotificaciones } from '../../../src/dominio/notificaciones/servicio.js';

const loggerSilencioso = {
  debug: () => {}, info: () => {}, warn: () => {}, error: () => {},
};

/**
 * Tubería completa del modo memoria (ADR 12, decisión 3): el hecho de negocio encola el
 * evento en el outbox, el relay lo publica y el publicador en memoria lo entrega al
 * consumidor M8, cuyo procesador es `procesarEvento`. Una redelivery del relay no duplica
 * notificaciones gracias a la deduplicación por `eventoId` y por claves de negocio.
 */
test('el modo memoria entrega el evento al consumidor y persiste la notificación', async () => {
  const pasajeroId = randomUUID();
  const conductorId = randomUUID();
  const viajeId = randomUUID();
  const outbox = crearRepositorioOutboxMemoria();

  const repositorios = crearRepositoriosNotificacionesMemoria();
  const notificador = crearNotificadorMemoria();
  const servicio = crearServicioNotificaciones({
    repositorios,
    notificador,
    generadorComprobante: {
      async generar() {
        return { pdf: Buffer.from('pdf'), hash: 'b'.repeat(64) };
      },
    },
    proveedorQr: {
      async generarPng() {
        return { png: Buffer.from('png'), dataUrl: 'data:image/png;base64,AAAA' };
      },
    },
    servicioContactos: {
      async obtenerContacto(usuarioId) {
        if (usuarioId === pasajeroId) {
          return {
            usuarioId,
            email: 'pasajero@prueba.local',
            telefono: null,
            nombre: 'Pasajero',
            rol: 'pasajero',
            estado: 'activo',
            canalPreferido: 'email',
          };
        }
        return null;
      },
      async obtenerContactos() {
        return [];
      },
    },
    servicioQrViajes: {
      async emitirTokenQr() {
        return null;
      },
    },
    servicioViajesConsulta: {
      async obtenerParticipantes({ viajeId: id }) {
        return id === viajeId
          ? {
            viajeId: id,
            clienteUsuarioId: pasajeroId,
            conductorUsuarioId: conductorId,
            clienteUsuarioIds: [pasajeroId],
            estado: 'asignado',
          }
          : null;
      },
      async aVistaDeViaje() {
        return null;
      },
    },
    servicioTarifas: null,
    reloj: { ahora: () => new Date('2026-11-22T12:00:00.000Z') },
    logger: loggerSilencioso,
  });

  const consumidor = crearConsumidorMemoria({ procesador: servicio.procesarEvento });
  const publicador = crearPublicadorMemoria();
  publicador.destinatario = (evento) => consumidor.procesar(evento);

  const relay = crearRelayOutbox({
    repositorio: outbox,
    publicador,
    logger: loggerSilencioso,
    lote: 10,
    reloj: () => Date.parse('2026-11-22T12:00:00.000Z'),
  });

  const eventoId = randomUUID();
  await outbox.guardar({
    id: eventoId,
    tipo: 'viajes.viaje_creado',
    agregadoId: viajeId,
    datos: { viajeId },
    requestId: 'req-memoria',
    traceparent: null,
    creadoEn: new Date('2026-11-22T12:00:00.000Z'),
  });

  await relay.ejecutar();

  // El relay marcó la publicación y el consumidor persistió el efecto.
  assert.ok(outbox.listar()[0].publicadoEn, 'la fila de outbox debe quedar publicada');
  const notificaciones = await repositorios.notificaciones.listarNotificaciones({
    destinatarioUsuarioId: pasajeroId,
    limite: 10,
  });
  assert.equal(notificaciones.length, 1);
  assert.equal(notificaciones[0].tipo, 'VIAJE_CREADO');
  assert.equal(notificaciones[0].eventoId, eventoId);
  assert.equal(notificaciones[0].estado, 'enviada');

  // At-least-once: el mismo evento entregado otra vez no duplica efectos.
  assert.equal(await publicador.publicar({
    eventoId,
    tipo: 'viajes.viaje_creado',
    agregadoId: viajeId,
    datos: { viajeId },
  }), true);
  const trasRedelivery = await repositorios.notificaciones.listarNotificaciones({
    destinatarioUsuarioId: pasajeroId,
    limite: 10,
  });
  assert.equal(trasRedelivery.length, 1);
  assert.equal(notificador.ultimosPara(pasajeroId).length, 1);
});

test('el consumidor en memoria delega en el procesador y expone iniciar/detener', async () => {
  const recibidos = [];
  const consumidor = crearConsumidorMemoria({
    procesador: async (evento) => {
      recibidos.push(evento);
    },
  });

  consumidor.iniciar();
  const evento = { eventoId: randomUUID(), tipo: 'despacho.solicitud_asignada' };
  await consumidor.procesar(evento);
  consumidor.detener();

  assert.deepEqual(recibidos, [evento]);
});
