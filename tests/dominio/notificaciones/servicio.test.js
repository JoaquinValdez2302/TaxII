import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearServicioNotificaciones } from '../../../src/dominio/notificaciones/servicio.js';
import { crearRepositoriosNotificacionesMemoria } from '../../../src/infra/memoria/notificaciones/repositorioNotificacionesMemoria.js';
import { crearNotificadorMemoria } from '../../../src/infra/externos/notificaciones/notificadorMemoria.js';
import { crearServicioTarifas } from '../../../src/dominio/tarifas/servicio.js';
import { crearRepositorioTarifasMemoria } from '../../../src/infra/memoria/tarifas/repositorioTarifasMemoria.js';
import { crearRepositorioOrdenesMemoria } from '../../../src/infra/memoria/tarifas/repositorioOrdenesMemoria.js';
import { OrdenCobro } from '../../../src/dominio/tarifas/modelos.js';

const PASAJERO = { id: randomUUID(), rol: 'pasajero' };
const ACOMPANANTE = { id: randomUUID(), rol: 'pasajero' };
const CONDUCTOR = { id: randomUUID(), rol: 'chofer' };
const OTRO_PASAJERO = { id: randomUUID(), rol: 'pasajero' };
const OPERADOR = { id: randomUUID(), rol: 'operador' };
const ADMINISTRADOR = { id: randomUUID(), rol: 'administrador' };

const HASH_PDF = 'a'.repeat(64);

function relojControlable(inicio = new Date('2026-11-22T12:00:00.000Z')) {
  let actual = new Date(inicio);
  return {
    ahora: () => new Date(actual),
    avanzar: (ms = 1_000) => {
      actual = new Date(actual.getTime() + ms);
      return new Date(actual);
    },
  };
}

function contactoDe(actor, { canalPreferido = 'email' } = {}) {
  return {
    usuarioId: actor.id,
    email: `${actor.rol}-${actor.id.slice(0, 8)}@prueba.local`,
    telefono: '+5491100000000',
    nombre: `Usuario ${actor.rol}`,
    rol: actor.rol,
    estado: 'activo',
    canalPreferido,
  };
}

function armar({
  viajeId = randomUUID(),
  conContactos = true,
  conOrdenes = {},
  resultadosQr = {},
} = {}) {
  const reloj = relojControlable();
  const repositorios = crearRepositoriosNotificacionesMemoria();
  const notificador = crearNotificadorMemoria();
  const generador = {
    llamadas: [],
    async generar({ tipo, datos }) {
      this.llamadas.push({ tipo, datos });
      return { pdf: Buffer.from(`pdf-${tipo}`), hash: HASH_PDF };
    },
  };
  const proveedor = {
    textos: [],
    async generarPng({ texto }) {
      this.textos.push(texto);
      return { png: Buffer.from('png'), dataUrl: 'data:image/png;base64,AAAA' };
    },
  };

  const contactos = new Map();
  for (const actor of [PASAJERO, ACOMPANANTE, CONDUCTOR, OTRO_PASAJERO, OPERADOR, ADMINISTRADOR]) {
    contactos.set(actor.id, contactoDe(actor));
  }
  const servicioContactos = {
    async obtenerContacto(usuarioId) {
      return conContactos ? (contactos.get(usuarioId) ?? null) : null;
    },
    async obtenerContactos(usuarioIds) {
      return usuarioIds.map((id) => contactos.get(id)).filter(Boolean);
    },
  };

  const vista = {
    id: viajeId,
    usuarioId: PASAJERO.id,
    conductorId: CONDUCTOR.id,
    estado: 'finalizado',
    origen: { latitud: -34.6, longitud: -58.4, direccion: 'Origen' },
    destino: { latitud: -34.5, longitud: -58.3, direccion: 'Destino' },
    estimacion: { distanciaMetros: 3000, duracionSegundos: 600 },
    recorrido: { distanciaMetros: 3100, duracionSegundos: 620, observaciones: null },
    capacidadPasajeros: 3,
    creadoEn: new Date('2026-11-22T11:30:00.000Z'),
    finalizadoEn: new Date('2026-11-22T12:00:00.000Z'),
  };

  const servicioViajesConsulta = {
    async obtenerParticipantes({ viajeId: id }) {
      if (id !== viajeId) return null;
      return {
        viajeId: id,
        clienteUsuarioId: PASAJERO.id,
        conductorUsuarioId: CONDUCTOR.id,
        clienteUsuarioIds: [PASAJERO.id, ACOMPANANTE.id],
        estado: 'finalizado',
      };
    },
    async aVistaDeViaje({ viajeId: id, solicitanteUsuarioId }) {
      if (id !== viajeId) return null;
      if (solicitanteUsuarioId !== PASAJERO.id) {
        const error = new Error('No tiene acceso a este viaje.');
        error.esErrorDeDominio = true;
        error.codigo = 'VIAJE_AJENO';
        throw error;
      }
      return { ...vista };
    },
  };

  const servicioQrViajes = {
    async emitirTokenQr({ viajeId: id, solicitanteUsuarioId }) {
      const resultado = resultadosQr[id];
      if (!resultado) return null;
      return {
        viajeId: id,
        tokenId: resultado.tokenId,
        token: resultado.token,
        expiraEn: resultado.expiraEn,
        solicitanteUsuarioId,
      };
    },
  };

  const servicioTarifas = {
    async obtenerResumenOrden({ ordenId }) {
      return conOrdenes[ordenId] ?? null;
    },
  };

  const servicio = crearServicioNotificaciones({
    repositorios,
    notificador,
    generadorComprobante: generador,
    proveedorQr: proveedor,
    servicioContactos,
    servicioQrViajes,
    servicioViajesConsulta,
    servicioTarifas,
    reloj,
    configuracion: { reintentosMaximos: 5, reintentoBaseMs: 60_000, lote: 100 },
    logger: { warn: () => {} },
  });

  return {
    reloj,
    repositorios,
    notificador,
    generador,
    proveedor,
    servicio,
    servicioContactos,
    contactos,
    contactoDe,
  };
}

function evento({ tipo, eventoId = randomUUID(), agregadoId = randomUUID(), datos = {} }) {
  return {
    eventoId,
    tipo,
    modulo: tipo.slice(0, tipo.indexOf('.')),
    agregadoId,
    datos,
    requestId: null,
    traceparent: null,
    publicadoEn: new Date().toISOString(),
  };
}

test('procesa los eventos de viaje notificando al pasajero principal', async () => {
  const viajeId = randomUUID();
  const { servicio, repositorios, notificador } = armar({ viajeId });

  const casos = [
    ['viajes.viaje_creado', 'VIAJE_CREADO'],
    ['viajes.conductor_arribo', 'CONDUCTOR_ARRIBO'],
    ['viajes.viaje_iniciado', 'VIAJE_INICIADO'],
    ['viajes.viaje_cancelado', 'VIAJE_CANCELADO'],
  ];
  for (const [tipo, tipoNotificacion] of casos) {
    const resumen = await servicio.procesarEvento(
      evento({ tipo, agregadoId: viajeId, datos: { viajeId } }),
    );
    assert.deepEqual(resumen, { procesado: true, notificaciones: 1, comprobantes: 0 }, tipo);

    const enviados = notificador.ultimosPara(PASAJERO.id);
    assert.equal(enviados.at(-1).tipo, tipoNotificacion, tipo);
    const guardadas = await repositorios.notificaciones.listarNotificaciones({
      destinatarioUsuarioId: PASAJERO.id,
      limite: 20,
    });
    assert.ok(
      guardadas.some((n) => n.tipo === tipoNotificacion && n.estado === 'enviada'),
      tipo,
    );
  }
});

test('la finalización notifica a pasajero y conductor y guarda el comprobante del viaje', async () => {
  const viajeId = randomUUID();
  const { servicio, repositorios, notificador, generador } = armar({ viajeId });

  const resumen = await servicio.procesarEvento(
    evento({ tipo: 'viajes.viaje_finalizado', agregadoId: viajeId, datos: { viajeId } }),
  );
  assert.deepEqual(resumen, { procesado: true, notificaciones: 2, comprobantes: 1 });

  const delPasajero = notificador.ultimosPara(PASAJERO.id);
  const delConductor = notificador.ultimosPara(CONDUCTOR.id);
  assert.equal(delPasajero.length, 1);
  assert.equal(delPasajero[0].tipo, 'VIAJE_FINALIZADO');
  assert.equal(delConductor.length, 1);
  assert.equal(delConductor[0].tipo, 'VIAJE_FINALIZADO');

  const comprobantes = await repositorios.comprobantes.listarComprobantes({
    usuarioId: PASAJERO.id,
    limite: 10,
  });
  assert.equal(comprobantes.length, 1);
  assert.equal(comprobantes[0].referenciaTipo, 'VIAJE');
  assert.equal(comprobantes[0].referenciaId, viajeId);
  assert.equal(comprobantes[0].hashPdf, HASH_PDF);
  const pdf = await repositorios.comprobantes.obtenerPdf(comprobantes[0].id);
  assert.deepEqual(pdf, Buffer.from('pdf-VIAJE'));
  assert.equal(generador.llamadas.length, 1);
  assert.equal(generador.llamadas[0].datos.id, viajeId);
});

test('despacho.solicitud_asignada notifica al pasajero según el contexto disponible', async () => {
  const viajeId = randomUUID();
  const solicitudId = randomUUID();
  const { servicio, notificador } = armar({ viajeId });

  // Con el viaje ya creado: los participantes salen del viaje.
  let resumen = await servicio.procesarEvento(evento({
    tipo: 'despacho.solicitud_asignada',
    agregadoId: solicitudId,
    datos: { viajeId, conductorUsuarioId: CONDUCTOR.id },
  }));
  assert.deepEqual(resumen, { procesado: true, notificaciones: 1, comprobantes: 0 });
  assert.equal(notificador.ultimosPara(PASAJERO.id).at(-1).tipo, 'CONDUCTOR_ASIGNADO');

  // Sin viaje (reservas M9, corte temprano): cae al clienteUsuarioId del mensaje.
  notificador.limpiar();
  resumen = await servicio.procesarEvento(evento({
    tipo: 'despacho.solicitud_asignada',
    agregadoId: randomUUID(),
    datos: { clienteUsuarioId: OTRO_PASAJERO.id },
  }));
  assert.equal(resumen.notificaciones, 1);
  assert.equal(notificador.ultimosPara(OTRO_PASAJERO.id).at(-1).tipo, 'CONDUCTOR_ASIGNADO');

  // Sin viaje ni cliente: no hay a quién notificar, pero el evento queda procesado.
  notificador.limpiar();
  resumen = await servicio.procesarEvento(evento({
    tipo: 'despacho.solicitud_asignada',
    agregadoId: randomUUID(),
    datos: {},
  }));
  assert.deepEqual(resumen, { procesado: true, notificaciones: 0, comprobantes: 0 });
  assert.equal(notificador.todos().length, 0);
});

test('los eventos de pago notifican al dueño de la orden y generan sus comprobantes', async () => {
  const ordenId = randomUUID();
  const resumenOrden = {
    ordenId,
    usuarioId: PASAJERO.id,
    conductorUsuarioId: CONDUCTOR.id,
    viajeId: randomUUID(),
    tipo: 'viaje',
    estado: 'capturada',
    importe: 810.5,
    moneda: 'ARS',
    creadoEn: new Date('2026-11-22T12:00:00.000Z'),
  };
  const { servicio, repositorios, notificador, generador } = armar({
    conOrdenes: { [ordenId]: resumenOrden },
  });

  const resumen = await servicio.procesarEvento(evento({
    tipo: 'tarifas.captura',
    agregadoId: ordenId,
    datos: { ordenId },
  }));
  assert.deepEqual(resumen, { procesado: true, notificaciones: 1, comprobantes: 1 });
  assert.equal(notificador.ultimosPara(PASAJERO.id).at(-1).tipo, 'PAGO_CAPTURADO');

  const comprobantes = await repositorios.comprobantes.listarComprobantes({
    usuarioId: PASAJERO.id,
    limite: 10,
  });
  assert.equal(comprobantes[0].referenciaTipo, 'PAGO');
  assert.equal(comprobantes[0].referenciaId, ordenId);
  assert.equal(generador.llamadas.at(-1).datos.ordenId, ordenId);

  // El rechazo notifica sin comprobante.
  const resumenRechazo = await servicio.procesarEvento(evento({
    tipo: 'tarifas.rechazo',
    agregadoId: ordenId,
    datos: { ordenId },
  }));
  assert.deepEqual(resumenRechazo, { procesado: true, notificaciones: 1, comprobantes: 0 });
  assert.equal(notificador.ultimosPara(PASAJERO.id).at(-1).tipo, 'PAGO_RECHAZADO');

  // El reintegro notifica y guarda su comprobante.
  const resumenReintegro = await servicio.procesarEvento(evento({
    tipo: 'tarifas.reintegro',
    agregadoId: ordenId,
    datos: { ordenId },
  }));
  assert.deepEqual(resumenReintegro, { procesado: true, notificaciones: 1, comprobantes: 1 });
  assert.equal(notificador.ultimosPara(PASAJERO.id).at(-1).tipo, 'REINTEGRO_EMITIDO');
  const todos = await repositorios.comprobantes.listarComprobantes({
    usuarioId: PASAJERO.id,
    limite: 10,
  });
  assert.equal(todos.filter((c) => c.referenciaTipo === 'REINTEGRO').length, 1);
});

test('un evento sin dueño resoluble se procesa sin efectos', async () => {
  const { servicio, notificador } = armar({});
  const resumen = await servicio.procesarEvento(evento({
    tipo: 'tarifas.captura',
    agregadoId: randomUUID(),
    datos: {},
  }));
  assert.deepEqual(resumen, { procesado: true, notificaciones: 0, comprobantes: 0 });
  assert.equal(notificador.todos().length, 0);
});

test('un evento repetido se deduplica por eventoId', async () => {
  const viajeId = randomUUID();
  const { servicio, notificador } = armar({ viajeId });
  const mensaje = evento({ tipo: 'viajes.viaje_creado', agregadoId: viajeId, datos: { viajeId } });

  const primero = await servicio.procesarEvento(mensaje);
  assert.equal(primero.procesado, true);
  const repetido = await servicio.procesarEvento(mensaje);
  assert.deepEqual(repetido, { duplicado: true });
  assert.equal(notificador.ultimosPara(PASAJERO.id).length, 1);
});

test('un redelivery sin fila de deduplicación no duplica efectos (clave de negocio)', async () => {
  const viajeId = randomUUID();
  const base = armar({ viajeId });
  const mensaje = evento({
    tipo: 'viajes.viaje_finalizado',
    agregadoId: viajeId,
    datos: { viajeId },
  });

  await base.servicio.procesarEvento(mensaje);

  // Un servicio nuevo sobre los mismos repositorios de efectos, pero con una tabla de
  // eventos procesados vacía: emula la pérdida de la fila de deduplicación (ADR 12/13).
  const repositoriosRedelivery = {
    ...crearRepositoriosNotificacionesMemoria(),
    notificaciones: base.repositorios.notificaciones,
    comprobantes: base.repositorios.comprobantes,
  };
  const redelivery = crearServicioNotificaciones({
    repositorios: repositoriosRedelivery,
    notificador: base.notificador,
    generadorComprobante: base.generador,
    proveedorQr: base.proveedor,
    servicioContactos: base.servicioContactos,
    servicioQrViajes: {
      emitirTokenQr: async () => null,
    },
    servicioViajesConsulta: {
      obtenerParticipantes: async () => ({
        viajeId,
        clienteUsuarioId: PASAJERO.id,
        conductorUsuarioId: CONDUCTOR.id,
        clienteUsuarioIds: [PASAJERO.id],
        estado: 'finalizado',
      }),
      aVistaDeViaje: async () => ({ id: viajeId, usuarioId: PASAJERO.id }),
    },
    servicioTarifas: null,
    reloj: base.reloj,
  });

  const resumen = await redelivery.procesarEvento(mensaje);
  assert.deepEqual(resumen, { procesado: true, notificaciones: 0, comprobantes: 0 });
  assert.equal(base.notificador.ultimosPara(PASAJERO.id).length, 1);
  assert.equal(base.notificador.ultimosPara(CONDUCTOR.id).length, 1);
  assert.equal(base.generador.llamadas.length, 1);
});

test('un tipo desconocido se ignora sin marcar el evento como procesado', async () => {
  const { servicio, repositorios, notificador } = armar({});
  const mensaje = evento({ tipo: 'modulo.otra_cosa' });

  const resumen = await servicio.procesarEvento(mensaje);
  assert.deepEqual(resumen, { ignorado: true });
  assert.equal(await repositorios.eventosProcesados.estaProcesado(mensaje.eventoId), false);
  assert.equal(notificador.todos().length, 0);
});

test('reenviarNotificacion sólo el dueño y sólo una notificación fallida', async () => {
  const viajeId = randomUUID();
  const { servicio, notificador, repositorios, reloj } = armar({ viajeId });
  notificador.forzarFallo({ tipo: 'VIAJE_CREADO' });

  await servicio.procesarEvento(
    evento({ tipo: 'viajes.viaje_creado', agregadoId: viajeId, datos: { viajeId } }),
  );
  const [fallida] = await repositorios.notificaciones.listarNotificaciones({
    destinatarioUsuarioId: PASAJERO.id,
    limite: 10,
  });
  assert.equal(fallida.estado, 'fallida');
  assert.equal(fallida.reintentos, 1);

  // Un ajeno no puede reenviar.
  await assert.rejects(
    servicio.reenviarNotificacion({ actor: OTRO_PASAJERO, notificacionId: fallida.id }),
    (error) => error.codigo === 'NOTIFICACION_AJENA' && error.estadoHttp === 403,
  );

  // Una notificación inexistente responde 404.
  await assert.rejects(
    servicio.reenviarNotificacion({ actor: PASAJERO, notificacionId: randomUUID() }),
    (error) => error.codigo === 'NOTIFICACION_NO_ENCONTRADA',
  );

  // El dueño reenvía: el intento nuevo queda registrado y el estado pasa a enviada.
  notificador.quitarFallo({ tipo: 'VIAJE_CREADO' });
  reloj.avanzar();
  const { notificacion } = await servicio.reenviarNotificacion({
    actor: PASAJERO,
    notificacionId: fallida.id,
  });
  assert.equal(notificacion.estado, 'enviada');
  assert.equal(notificacion.reintentos, 1);
  assert.equal(notificador.ultimosPara(PASAJERO.id).length, 2);

  // Ya enviada: no es reenviable.
  await assert.rejects(
    servicio.reenviarNotificacion({ actor: PASAJERO, notificacionId: fallida.id }),
    (error) => error.codigo === 'NOTIFICACION_NO_REENVIABLE' && error.estadoHttp === 409,
  );
});

test('emitirQr devuelve el QR sin exponer nunca el token', async () => {
  const viajeId = randomUUID();
  const token = 'token-opaco-de-alta-entropia';
  const tokenId = randomUUID();
  const expiraEn = new Date('2026-11-22T12:05:00.000Z');
  const { servicio, proveedor, repositorios } = armar({
    viajeId,
    resultadosQr: { [viajeId]: { tokenId, token, expiraEn } },
  });

  const resultado = await servicio.emitirQr({ actor: PASAJERO, viajeId });

  assert.deepEqual(Object.keys(resultado).sort(), [
    'expiraEn', 'id', 'qrDataUrl', 'tokenId', 'viajeId',
  ]);
  assert.equal(resultado.viajeId, viajeId);
  assert.equal(resultado.tokenId, tokenId);
  assert.equal(JSON.stringify(resultado).includes(token), false, 'el token no sale en la respuesta');

  // El token sólo llegó al proveedor del QR, una única vez.
  assert.deepEqual(proveedor.textos, [token]);

  // La fila guardada referencia el token de M6, nunca el secreto.
  const guardados = repositorios.qrs.listar();
  assert.equal(guardados.length, 1);
  assert.equal(guardados[0].tokenId, tokenId);
  assert.equal(JSON.stringify(guardados[0]).includes(token), false);
});

test('emitirQr sin token disponible responde QR_NO_DISPONIBLE', async () => {
  const { servicio } = armar({ viajeId: randomUUID() });
  await assert.rejects(
    servicio.emitirQr({ actor: PASAJERO, viajeId: randomUUID() }),
    (error) => error.codigo === 'QR_NO_DISPONIBLE',
  );
});

test('generarComprobanteViaje sólo para el pasajero y una sola vez por viaje', async () => {
  const viajeId = randomUUID();
  const { servicio, generador, repositorios } = armar({ viajeId });

  const primero = await servicio.generarComprobanteViaje({ actor: PASAJERO, viajeId });
  assert.equal(primero.referenciaTipo, 'VIAJE');
  assert.equal(primero.referenciaId, viajeId);

  // La segunda llamada devuelve los metadatos existentes sin regenerar el PDF.
  const segundo = await servicio.generarComprobanteViaje({ actor: PASAJERO, viajeId });
  assert.equal(segundo.id, primero.id);
  assert.equal(generador.llamadas.length, 1);

  const comprobantes = await repositorios.comprobantes.listarComprobantes({
    usuarioId: PASAJERO.id,
    limite: 10,
  });
  assert.equal(comprobantes.length, 1);

  // Un no participante recibe COMPROBANTE_AJENO (la pertenencia la verifica M6).
  await assert.rejects(
    servicio.generarComprobanteViaje({ actor: OTRO_PASAJERO, viajeId }),
    (error) => error.codigo === 'COMPROBANTE_AJENO' && error.estadoHttp === 403,
  );

  // Un viaje inexistente responde COMPROBANTE_NO_DISPONIBLE.
  await assert.rejects(
    servicio.generarComprobanteViaje({ actor: PASAJERO, viajeId: randomUUID() }),
    (error) => error.codigo === 'COMPROBANTE_NO_DISPONIBLE',
  );
});

test('obtenerComprobante entrega el PDF sólo a su dueño', async () => {
  const viajeId = randomUUID();
  const { servicio, repositorios } = armar({ viajeId });

  const generado = await servicio.generarComprobanteViaje({ actor: PASAJERO, viajeId });

  const { comprobante, pdfBytes } = await servicio.obtenerComprobante({
    actor: PASAJERO,
    comprobanteId: generado.id,
  });
  assert.equal(comprobante.referenciaTipo, 'VIAJE');
  assert.ok(Buffer.isBuffer(pdfBytes));

  await assert.rejects(
    servicio.obtenerComprobante({ actor: OTRO_PASAJERO, comprobanteId: generado.id }),
    (error) => error.codigo === 'COMPROBANTE_AJENO',
  );
  await assert.rejects(
    servicio.obtenerComprobante({ actor: PASAJERO, comprobanteId: randomUUID() }),
    (error) => error.codigo === 'COMPROBANTE_NO_DISPONIBLE',
  );

  const listado = await servicio.listarComprobantes({ actor: PASAJERO });
  assert.equal(listado.comprobantes.length, 1);
  const ajeno = await servicio.listarComprobantes({ actor: OTRO_PASAJERO });
  assert.equal(ajeno.comprobantes.length, 0);
  await repositorios.comprobantes.obtenerPdf(generado.id);
});

test('abrirTicket exige pertenencia al viaje referenciado o referencia general', async () => {
  const viajeId = randomUUID();
  const { servicio, repositorios } = armar({ viajeId });

  const { ticket } = await servicio.abrirTicket({
    actor: PASAJERO,
    referenciaTipo: 'viaje',
    referenciaId: viajeId,
    motivo: 'PROBLEMA_VIAJE',
    descripcion: 'El conductor no llegó al punto de retiro.',
  });
  assert.equal(ticket.estado, 'abierto');
  assert.equal(ticket.creadoPorUsuarioId, PASAJERO.id);
  assert.equal(ticket.asignadoAUsuarioId, null);

  // Un acompañante también es participante del viaje.
  const delAcompanante = await servicio.abrirTicket({
    actor: ACOMPANANTE,
    referenciaTipo: 'viaje',
    referenciaId: viajeId,
    motivo: 'CONSULTA',
    descripcion: 'Quiero saber cómo dividimos el costo.',
  });
  assert.equal(delAcompanante.ticket.estado, 'abierto');

  // Un ajeno no puede abrir un ticket referenciando ese viaje.
  await assert.rejects(
    servicio.abrirTicket({
      actor: OTRO_PASAJERO,
      referenciaTipo: 'viaje',
      referenciaId: viajeId,
      motivo: 'PROBLEMA_VIAJE',
      descripcion: 'No me corresponde este viaje.',
    }),
    (error) => error.codigo === 'TICKET_AJENO',
  );

  // La referencia general está abierta a cualquier autenticado.
  const general = await servicio.abrirTicket({
    actor: OPERADOR,
    referenciaTipo: 'general',
    motivo: 'CONSULTA',
    descripcion: 'Consulta general sobre la plataforma.',
  });
  assert.equal(general.ticket.referenciaId, null);

  // El historial guarda la creación con estado anterior nulo.
  assert.equal(repositorios.tickets.listarHistorial(ticket.id).length, 1);
  assert.equal(repositorios.tickets.listarHistorial(ticket.id)[0].estadoAnterior, null);
});

test('abrirTicket valida motivo, descripción y tipo de referencia', async () => {
  const viajeId = randomUUID();
  const { servicio } = armar({ viajeId });

  await assert.rejects(
    servicio.abrirTicket({
      actor: PASAJERO, referenciaTipo: 'viaje', referenciaId: viajeId,
      motivo: 'MOTIVO_INVENTADO', descripcion: 'Descripción válida.',
    }),
    (error) => error.codigo === 'DATOS_INVALIDOS',
  );
  await assert.rejects(
    servicio.abrirTicket({
      actor: PASAJERO, referenciaTipo: 'viaje', referenciaId: viajeId,
      motivo: 'CONSULTA', descripcion: '   ',
    }),
    (error) => error.codigo === 'DATOS_INVALIDOS',
  );
  await assert.rejects(
    servicio.abrirTicket({
      actor: PASAJERO, referenciaTipo: 'inventada',
      motivo: 'CONSULTA', descripcion: 'Descripción válida.',
    }),
    (error) => error.codigo === 'DATOS_INVALIDOS',
  );
});

test('la máquina de estados del ticket autoriza y rechaza transiciones', async () => {
  const viajeId = randomUUID();
  const { servicio, repositorios } = armar({ viajeId });

  const { ticket } = await servicio.abrirTicket({
    actor: PASAJERO,
    referenciaTipo: 'viaje',
    referenciaId: viajeId,
    motivo: 'PROBLEMA_PAGO',
    descripcion: 'Me cobraron dos veces.',
  });

  // resolver desde abierto no está permitido.
  await assert.rejects(
    servicio.cambiarEstadoTicket({
      actor: OPERADOR, ticketId: ticket.id, transicion: 'resolver',
    }),
    (error) => error.codigo === 'TRANSICION_TICKET_NO_PERMITIDA',
  );

  // atender: abierto → en_proceso, con responsable asignado (por omisión, el actor).
  const atendido = await servicio.cambiarEstadoTicket({
    actor: OPERADOR, ticketId: ticket.id, transicion: 'atender',
  });
  assert.equal(atendido.ticket.estado, 'en_proceso');
  assert.equal(atendido.ticket.asignadoAUsuarioId, OPERADOR.id);

  // resolver: en_proceso → resuelto.
  const resuelto = await servicio.cambiarEstadoTicket({
    actor: OPERADOR, ticketId: ticket.id, transicion: 'resolver',
  });
  assert.equal(resuelto.ticket.estado, 'resuelto');
  assert.equal(resuelto.ticket.cerradoEn, null);

  // reabrir: resuelto → en_proceso.
  const reabierto = await servicio.cambiarEstadoTicket({
    actor: ADMINISTRADOR, ticketId: ticket.id, transicion: 'reabrir',
  });
  assert.equal(reabierto.ticket.estado, 'en_proceso');

  // cerrar desde en_proceso, con fecha de cierre.
  const cerrado = await servicio.cambiarEstadoTicket({
    actor: ADMINISTRADOR, ticketId: ticket.id, transicion: 'cerrar',
  });
  assert.equal(cerrado.ticket.estado, 'cerrado');
  assert.ok(cerrado.ticket.cerradoEn);

  // reabrir desde cerrado no está permitido: cerrado es terminal.
  await assert.rejects(
    servicio.cambiarEstadoTicket({
      actor: ADMINISTRADOR, ticketId: ticket.id, transicion: 'reabrir',
    }),
    (error) => error.codigo === 'TRANSICION_TICKET_NO_PERMITIDA',
  );

  assert.deepEqual(
    repositorios.tickets.listarHistorial(ticket.id).map((fila) => fila.estadoNuevo),
    ['abierto', 'en_proceso', 'resuelto', 'en_proceso', 'cerrado'],
  );
});

test('cambiarEstadoTicket sólo personal o el responsable asignado, y la carrera condicional pierde', async () => {
  const viajeId = randomUUID();
  const { servicio } = armar({ viajeId });
  const { ticket } = await servicio.abrirTicket({
    actor: PASAJERO,
    referenciaTipo: 'viaje',
    referenciaId: viajeId,
    motivo: 'OTRO',
    descripcion: 'Necesito ayuda con mi cuenta.',
  });

  // Un pasajero cualquiera no puede atender.
  await assert.rejects(
    servicio.cambiarEstadoTicket({
      actor: OTRO_PASAJERO, ticketId: ticket.id, transicion: 'atender',
    }),
    (error) => error.codigo === 'ROL_INSUFICIENTE',
  );

  // El operador asigna el ticket a otro usuario.
  const atendido = await servicio.cambiarEstadoTicket({
    actor: OPERADOR, ticketId: ticket.id, transicion: 'atender',
    asignadoAUsuarioId: PASAJERO.id,
  });
  assert.equal(atendido.ticket.asignadoAUsuarioId, PASAJERO.id);

  // El responsable asignado puede resolver aunque no sea personal de operación.
  const resuelto = await servicio.cambiarEstadoTicket({
    actor: PASAJERO, ticketId: ticket.id, transicion: 'resolver',
  });
  assert.equal(resuelto.ticket.estado, 'resuelto');

  // Carrera condicional: la segunda transición sobre el estado ya cambiado pierde.
  await assert.rejects(
    servicio.cambiarEstadoTicket({
      actor: PASAJERO, ticketId: ticket.id, transicion: 'resolver',
    }),
    (error) => error.codigo === 'TRANSICION_TICKET_NO_PERMITIDA',
  );
});

test('listar y obtener tickets respetan dueño, personal y participantes del viaje', async () => {
  const viajeId = randomUUID();
  const { servicio } = armar({ viajeId });

  const propio = await servicio.abrirTicket({
    actor: PASAJERO,
    referenciaTipo: 'viaje',
    referenciaId: viajeId,
    motivo: 'CONSULTA',
    descripcion: 'Consulta sobre mi viaje.',
  });
  const ajeno = await servicio.abrirTicket({
    actor: OTRO_PASAJERO,
    referenciaTipo: 'general',
    motivo: 'OTRO',
    descripcion: 'Consulta general de otro usuario.',
  });

  // El dueño ve el suyo.
  const { ticket } = await servicio.obtenerTicket({
    actor: PASAJERO, ticketId: propio.ticket.id,
  });
  assert.equal(ticket.id, propio.ticket.id);

  // El acompañante es participante del viaje referenciado y puede verlo.
  const comoAcompanante = await servicio.obtenerTicket({
    actor: ACOMPANANTE, ticketId: propio.ticket.id,
  });
  assert.equal(comoAcompanante.ticket.id, propio.ticket.id);

  // El conductor también participa del viaje.
  const comoConductor = await servicio.obtenerTicket({
    actor: CONDUCTOR, ticketId: propio.ticket.id,
  });
  assert.equal(comoConductor.ticket.id, propio.ticket.id);

  // Un tercero sin relación recibe TICKET_AJENO.
  const tercero = { id: randomUUID(), rol: 'pasajero' };
  await assert.rejects(
    servicio.obtenerTicket({ actor: tercero, ticketId: propio.ticket.id }),
    (error) => error.codigo === 'TICKET_AJENO',
  );
  await assert.rejects(
    servicio.obtenerTicket({ actor: tercero, ticketId: randomUUID() }),
    (error) => error.codigo === 'TICKET_NO_ENCONTRADO',
  );

  // El listado del pasajero sólo trae los suyos; el del personal, todos.
  const delPasajero = await servicio.listarTickets({ actor: PASAJERO });
  assert.equal(delPasajero.tickets.length, 1);
  assert.equal(delPasajero.tickets[0].id, propio.ticket.id);

  const delPersonal = await servicio.listarTickets({ actor: OPERADOR });
  assert.equal(delPersonal.tickets.length, 2);
  const ids = delPersonal.tickets.map((t) => t.id).sort();
  assert.deepEqual(ids, [propio.ticket.id, ajeno.ticket.id].sort());
});

test('listar y obtener notificaciones sólo del destinatario', async () => {
  const viajeId = randomUUID();
  const { servicio, repositorios } = armar({ viajeId });
  await servicio.procesarEvento(
    evento({ tipo: 'viajes.viaje_creado', agregadoId: viajeId, datos: { viajeId } }),
  );

  const [notificacion] = await repositorios.notificaciones.listarNotificaciones({
    destinatarioUsuarioId: PASAJERO.id,
    limite: 10,
  });

  const { notificaciones } = await servicio.listarNotificaciones({ actor: PASAJERO });
  assert.equal(notificaciones.length, 1);
  const { notificacion: obtenida } = await servicio.obtenerNotificacion({
    actor: PASAJERO,
    id: notificacion.id,
  });
  assert.equal(obtenida.id, notificacion.id);

  await assert.rejects(
    servicio.obtenerNotificacion({ actor: OTRO_PASAJERO, id: notificacion.id }),
    (error) => error.codigo === 'NOTIFICACION_AJENA',
  );
  assert.equal(
    (await servicio.listarNotificaciones({ actor: OTRO_PASAJERO })).notificaciones.length,
    0,
  );
});

test('reintentarPendientes reintenta lo vencido y agota lo irresoluble', async () => {
  const viajeId = randomUUID();
  const { servicio, notificador, repositorios, reloj, contactoDe } = armar({ viajeId });
  notificador.forzarFallo({ tipo: 'VIAJE_CREADO' });

  await servicio.procesarEvento(
    evento({ tipo: 'viajes.viaje_creado', agregadoId: viajeId, datos: { viajeId } }),
  );

  // Antes del backoff no hay nada que reintentar.
  let pasada = await servicio.reintentarPendientes();
  assert.equal(pasada.reintentados, 0);

  // Pasado el backoff (base * 2^1 tras el primer fallo) y con el canal sano, reintenta.
  reloj.avanzar(120_001);
  notificador.quitarFallo({ tipo: 'VIAJE_CREADO' });
  pasada = await servicio.reintentarPendientes();
  assert.equal(pasada.reintentados, 1);
  const [enviada] = await repositorios.notificaciones.listarNotificaciones({
    destinatarioUsuarioId: PASAJERO.id,
    limite: 10,
  });
  assert.equal(enviada.estado, 'enviada');
  assert.equal(notificador.ultimosPara(PASAJERO.id).length, 2);
  assert.ok(contactoDe(PASAJERO));
});

test('reintentarPendientes cuenta como fallido a un destinatario sin contacto', async () => {
  const viajeId = randomUUID();
  const { servicio, notificador, repositorios, reloj, contactos } = armar({ viajeId });
  notificador.forzarFallo({ tipo: 'VIAJE_CREADO' });

  await servicio.procesarEvento(
    evento({ tipo: 'viajes.viaje_creado', agregadoId: viajeId, datos: { viajeId } }),
  );

  // El contacto desaparece después del primer envío: el reintento no puede progresar.
  contactos.clear();
  reloj.avanzar(120_001);

  const pasada = await servicio.reintentarPendientes();
  assert.equal(pasada.reintentados, 1);

  const [fallida] = await repositorios.notificaciones.listarNotificaciones({
    destinatarioUsuarioId: PASAJERO.id,
    limite: 10,
  });
  assert.equal(fallida.estado, 'fallida');
  assert.equal(fallida.reintentos, 2);
});

test('el puerto de tarifas resuelve al dueño de una orden sin actor', async () => {
  const reloj = relojControlable();
  const repositorioOrdenes = crearRepositorioOrdenesMemoria();
  const servicioTarifas = crearServicioTarifas({
    repositorio: crearRepositorioTarifasMemoria(),
    repositorioOrdenes,
    tokenizador: null,
    pasarelaPagos: null,
    servicioMapas: null,
    reloj,
    cotizacionTtlMs: 600_000,
  });

  const ordenId = randomUUID();
  const viajeId = randomUUID();
  const creadoEn = reloj.ahora();
  await repositorioOrdenes.crearSiFalta(new OrdenCobro({
    id: ordenId,
    usuarioId: PASAJERO.id,
    conductorUsuarioId: CONDUCTOR.id,
    viajeId,
    reservaId: null,
    cotizacionId: null,
    tipo: 'viaje',
    estado: 'capturada',
    importeCentavos: 81_050,
    moneda: 'ARS',
    comisionCentavos: 16_210,
    netoCentavos: 64_840,
    reintegradoCentavos: 0,
    metodoPagoId: null,
    reglaReparto: 'partes_iguales',
    detalle: {},
    motivoEstado: null,
    creadoEn,
    actualizadoEn: creadoEn,
    capturadoEn: creadoEn,
  }));

  const resumen = await servicioTarifas.obtenerResumenOrden({ ordenId });
  assert.equal(resumen.usuarioId, PASAJERO.id);
  assert.equal(resumen.conductorUsuarioId, CONDUCTOR.id);
  assert.equal(resumen.viajeId, viajeId);
  assert.equal(resumen.estado, 'capturada');
  assert.equal(resumen.importe, 810.5);
  assert.equal(JSON.stringify(resumen).includes('detalle'), false);

  assert.equal(await servicioTarifas.obtenerResumenOrden({ ordenId: randomUUID() }), null);
});
