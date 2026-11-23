import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  conductorListo, iniciarViaje, leerEventos, sesionOperador,
  sesionPasajero, viajeAsignado,
} from '../ayudas/viajes.js';
import {
  generarTokenQr, hashearTokenQr,
} from '../../src/dominio/viajes/valores.js';

test('flujo M6 completo: apertura, arribo, inicio verificado y finalización', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, solicitudId, viaje } = await viajeAsignado(app);
  assert.equal(viaje.estado, 'asignado');
  assert.equal(viaje.codigoEmitido, false);

  const arribo = await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });
  assert.equal(arribo.estado, 200);
  assert.equal(arribo.cuerpo.viaje.estado, 'arribado');

  const codigo = await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: cliente.token,
  });
  assert.equal(codigo.estado, 201);
  assert.match(codigo.cuerpo.codigoVerificacion, /^\d{6}$/);

  // El conductor no puede ver el código por ninguna vía.
  const vistaConductor = await peticion(app.baseUrl, `/viajes/${viaje.id}`, {
    token: conductor.token,
  });
  assert.equal(vistaConductor.cuerpo.viaje.codigoVerificacion, undefined);
  assert.equal(vistaConductor.cuerpo.viaje.codigoEmitido, true);
  assert.ok(!JSON.stringify(vistaConductor.cuerpo).includes(codigo.cuerpo.codigoVerificacion));

  const inicio = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: codigo.cuerpo.codigoVerificacion },
  });
  assert.equal(inicio.estado, 200);
  assert.equal(inicio.cuerpo.viaje.estado, 'en_curso');

  const fin = await peticion(app.baseUrl, `/viajes/${viaje.id}/finalizacion`, {
    method: 'POST', token: conductor.token,
    body: { distanciaMetros: 2_450, duracionSegundos: 600, observaciones: 'Sin novedades' },
  });
  assert.equal(fin.estado, 200);
  assert.equal(fin.cuerpo.viaje.estado, 'finalizado');
  assert.equal(fin.cuerpo.viaje.recorrido.distanciaMetros, 2_450);

  // Al finalizar, el conductor queda fuera de servicio hasta volver a anunciarse.
  const perfil = await peticion(app.baseUrl, '/conductores/me', { token: conductor.token });
  assert.equal(perfil.cuerpo.perfil.estadoOperativo, 'no_disponible');

  // M6 cierra la solicitud de M5 como completada, fuera del índice de solicitudes activas.
  const solicitud = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}`, {
    token: cliente.token,
  });
  assert.equal(solicitud.estado, 200, JSON.stringify(solicitud.cuerpo));
  assert.equal(solicitud.cuerpo.solicitud.estado, 'completada');
  assert.ok(solicitud.cuerpo.solicitud.cerradaEn);

  const eventos = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}/eventos`, {
    token: cliente.token,
  });
  assert.ok(eventos.cuerpo.eventos.some((evento) => evento.tipo === 'solicitud_completada'));
});

test('M6 desbloquea M2 y M3: historial y ambas calificaciones dejan de responder 503',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const contexto = await viajeAsignado(app);
    const { cliente, conductor } = contexto;

    // Antes de que exista un viaje finalizado, el historial responde pero vacío de cierres.
    await peticion(app.baseUrl, '/clientes/me', {
      method: 'PUT', token: cliente.token, body: { telefono: '+54 11 4444-5555' },
    });

    await iniciarViaje(app, contexto);
    const fin = await peticion(app.baseUrl, `/viajes/${contexto.viaje.id}/finalizacion`, {
      method: 'POST', token: conductor.token, body: { distanciaMetros: 2_000 },
    });
    assert.equal(fin.estado, 200);

    // RF-2.5: historial del cliente, antes 503.
    const historial = await peticion(app.baseUrl, '/clientes/me/viajes', {
      token: cliente.token,
    });
    assert.equal(historial.estado, 200, JSON.stringify(historial.cuerpo));
    assert.equal(historial.cuerpo.viajes.length, 1);
    assert.equal(historial.cuerpo.viajes[0].id, contexto.viaje.id);
    assert.equal(historial.cuerpo.viajes[0].estado, 'finalizado');

    // RF-2.6: el cliente califica al conductor, antes 503.
    const calificacion = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
      method: 'POST', token: cliente.token,
      body: { viajeId: contexto.viaje.id, puntaje: 5, comentario: 'Muy buen viaje' },
    });
    assert.equal(calificacion.estado, 201, JSON.stringify(calificacion.cuerpo));
    assert.equal(calificacion.cuerpo.calificacion.conductorId, conductor.usuario.id);

    // RF-3.7: el conductor califica al cliente, antes 503.
    const delConductor = await peticion(app.baseUrl, '/conductores/me/calificaciones', {
      method: 'POST', token: conductor.token,
      body: {
        viajeId: contexto.viaje.id,
        clienteUsuarioId: cliente.usuario.id,
        puntaje: 4,
        comentario: 'Puntual',
      },
    });
    assert.equal(delConductor.estado, 201, JSON.stringify(delConductor.cuerpo));
  });

test('M6: no se puede calificar un viaje que no está finalizado', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const contexto = await viajeAsignado(app);

  // Calificar exige perfil de cliente: sin él, M2 corta antes de mirar el viaje y responde
  // 404 por el perfil, que no es lo que este test quiere ejercitar.
  await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT', token: contexto.cliente.token, body: { telefono: '+54 11 4444-5555' },
  });

  const calificacion = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
    method: 'POST', token: contexto.cliente.token,
    body: { viajeId: contexto.viaje.id, puntaje: 5 },
  });

  assert.equal(calificacion.estado, 409, JSON.stringify(calificacion.cuerpo));
  assert.equal(calificacion.cuerpo.error.codigo, 'VIAJE_NO_FINALIZADO');
});

test('RF-6.7: la cancelación del conductor devuelve la solicitud al despacho', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const contexto = await viajeAsignado(app);
  const { cliente, conductor, solicitudId, viaje } = contexto;

  const cancelacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/cancelacion-conductor`, {
    method: 'POST', token: conductor.token,
    body: { motivo: 'Tuve una emergencia mecánica' },
  });
  assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));
  assert.equal(cancelacion.cuerpo.viaje.canceladoPor, 'conductor');
  assert.equal(cancelacion.cuerpo.viaje.cargoCancelacion.aplica, false);
  assert.equal(cancelacion.cuerpo.solicitudReabierta, true);

  // La solicitud volvió a buscar, sin conductor asignado.
  const solicitud = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}`, {
    token: cliente.token,
  });
  assert.equal(solicitud.cuerpo.solicitud.estado, 'buscando');
  assert.equal(solicitud.cuerpo.solicitud.conductorUsuarioId, null);

  // La reapertura quedó en la bitácora de M5.
  const eventos = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}/eventos`, {
    token: cliente.token,
  });
  assert.ok(eventos.cuerpo.eventos.some((evento) => evento.tipo === 'solicitud_reabierta'));
});

test('RF-6.6: la cancelación del cliente registra el cargo calculado por M7', async (t) => {
  const app = await crearAppDePrueba({ VIAJES_GRACIA_CANCELACION_MS: '0' });
  t.after(() => app.cerrar());

  const { cliente, solicitudId, viaje } = await viajeAsignado(app);

  const cancelacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/cancelacion-cliente`, {
    method: 'POST', token: cliente.token, body: { motivo: 'Conseguí otro transporte' },
  });

  assert.equal(cancelacion.estado, 200);
  assert.equal(cancelacion.cuerpo.viaje.estado, 'cancelado');
  assert.equal(cancelacion.cuerpo.viaje.cargoCancelacion.aplica, true);
  assert.ok(cancelacion.cuerpo.viaje.cargoCancelacion.importe > 0);
  assert.equal(cancelacion.cuerpo.viaje.cargoCancelacion.origen, 'tarifas');
  assert.equal(cancelacion.cuerpo.solicitudReabierta, false);

  // El viaje cancelado por el cliente cierra la solicitud como cancelada, no la reabre.
  const solicitud = await peticion(app.baseUrl, `/despacho/solicitudes/${solicitudId}`, {
    token: cliente.token,
  });
  assert.equal(solicitud.cuerpo.solicitud.estado, 'cancelada');
  assert.equal(solicitud.cuerpo.solicitud.motivoCierre, 'Conseguí otro transporte');
});

test('RF-6.6: con ventana de gracia amplia la cancelación del cliente no tiene cargo',
  async (t) => {
    const app = await crearAppDePrueba({ VIAJES_GRACIA_CANCELACION_MS: '3600000' });
    t.after(() => app.cerrar());

    const { cliente, viaje } = await viajeAsignado(app);
    const cancelacion = await peticion(app.baseUrl, `/viajes/${viaje.id}/cancelacion-cliente`, {
      method: 'POST', token: cliente.token, body: { motivo: 'Me equivoqué de dirección' },
    });

    assert.equal(cancelacion.cuerpo.viaje.cargoCancelacion.aplica, false);
    assert.equal(cancelacion.cuerpo.viaje.cargoCancelacion.importe, 0);
  });

test('M5/M6: la cancelación del operador con el viaje en curso cierra la solicitud',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const contexto = await viajeAsignado(app);
    await iniciarViaje(app, contexto);
    const operador = await sesionOperador(app);

    const cancelacion = await peticion(app.baseUrl,
      `/viajes/${contexto.viaje.id}/cancelacion-operador`, {
        method: 'POST', token: operador.token, body: { motivo: 'Incidente en la vía' },
      });
    assert.equal(cancelacion.estado, 200, JSON.stringify(cancelacion.cuerpo));
    assert.equal(cancelacion.cuerpo.solicitudReabierta, false);

    const solicitud = await peticion(app.baseUrl,
      `/despacho/solicitudes/${contexto.solicitudId}`, {
        token: contexto.cliente.token,
      });
    assert.equal(solicitud.cuerpo.solicitud.estado, 'cancelada');
    assert.equal(solicitud.cuerpo.solicitud.motivoCierre, 'Incidente en la vía');
  });

test('M5/M6: tras finalizar, el mismo conductor toma otro viaje sin cerrar la solicitud a mano',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const primero = await viajeAsignado(app);
    await iniciarViaje(app, primero);
    const fin = await peticion(app.baseUrl, `/viajes/${primero.viaje.id}/finalizacion`, {
      method: 'POST', token: primero.conductor.token, body: { distanciaMetros: 1_800 },
    });
    assert.equal(fin.estado, 200, JSON.stringify(fin.cuerpo));

    // Vuelve a anunciarse: finalizar lo deja `no_disponible`, igual que en la operación real.
    const disponibilidad = await peticion(app.baseUrl, '/conductores/me/disponibilidad', {
      method: 'PUT', token: primero.conductor.token,
      body: {
        conectado: true,
        disponible: true,
        vehiculoId: primero.conductor.vehiculoId,
      },
    });
    assert.equal(disponibilidad.estado, 200, JSON.stringify(disponibilidad.cuerpo));

    const segundoPasajero = await sesionPasajero(app);
    const segundo = await viajeAsignado(app, {
      admin: primero.administrador,
      pasajero: segundoPasajero,
      chofer: primero.conductor,
    });

    assert.notEqual(segundo.viaje.id, primero.viaje.id);
    assert.equal(segundo.viaje.conductorUsuarioId, primero.conductor.usuario.id);
  });

test('RF-6.4: el inicio exige código emitido, y los intentos fallidos bloquean', async (t) => {
  const app = await crearAppDePrueba({ VIAJES_INTENTOS_CODIGO_MAXIMOS: '2' });
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });

  const sinCodigo = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, body: { codigoVerificacion: '123456' },
  });
  assert.equal(sinCodigo.estado, 409);
  assert.equal(sinCodigo.cuerpo.error.codigo, 'CODIGO_NO_EMITIDO');

  const emision = await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: cliente.token,
  });
  const incorrecto = emision.cuerpo.codigoVerificacion === '000000' ? '111111' : '000000';

  const primero = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, body: { codigoVerificacion: incorrecto },
  });
  assert.equal(primero.cuerpo.error.codigo, 'CODIGO_VERIFICACION_INVALIDO');

  const segundo = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, body: { codigoVerificacion: incorrecto },
  });
  assert.equal(segundo.cuerpo.error.codigo, 'INICIO_BLOQUEADO');

  // El cliente desbloquea emitiendo uno nuevo.
  const nueva = await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: cliente.token,
  });
  const inicio = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: nueva.cuerpo.codigoVerificacion },
  });
  assert.equal(inicio.estado, 200);
  assert.equal(inicio.cuerpo.viaje.estado, 'en_curso');
});

test('RF-6.8: el historial de transiciones se consulta por HTTP', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const contexto = await viajeAsignado(app);
  await iniciarViaje(app, contexto);
  await peticion(app.baseUrl, `/viajes/${contexto.viaje.id}/finalizacion`, {
    method: 'POST', token: contexto.conductor.token, body: { distanciaMetros: 1_800 },
  });

  const historial = await peticion(app.baseUrl, `/viajes/${contexto.viaje.id}/transiciones`, {
    token: contexto.cliente.token,
  });
  assert.equal(historial.estado, 200);
  assert.deepEqual(historial.cuerpo.transiciones.map((t) => t.tipo), [
    'viaje_creado', 'conductor_arribo', 'codigo_emitido', 'viaje_iniciado', 'viaje_finalizado',
  ]);

  const parcial = await peticion(app.baseUrl,
    `/viajes/${contexto.viaje.id}/transiciones?desdeSecuencia=3`, {
      token: contexto.cliente.token,
    });
  assert.deepEqual(parcial.cuerpo.transiciones.map((t) => t.secuencia), [4, 5]);
});

test('M6: idempotencia en las transiciones con la misma Idempotency-Key', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { conductor, viaje } = await viajeAsignado(app);
  const clave = `arribo-${randomUUID()}`;

  const primera = await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token, headers: { 'idempotency-key': clave },
  });
  const repetida = await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token, headers: { 'idempotency-key': clave },
  });

  assert.equal(primera.estado, 200);
  assert.equal(repetida.estado, 200);
  assert.equal(repetida.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(repetida.cuerpo, primera.cuerpo);

  // Y el historial registra un solo arribo.
  const historial = await peticion(app.baseUrl, `/viajes/${viaje.id}/transiciones`, {
    token: conductor.token,
  });
  const arribos = historial.cuerpo.transiciones.filter((t) => t.tipo === 'conductor_arribo');
  assert.equal(arribos.length, 1);
});

test('M6: la creación del viaje es idempotente respecto de la solicitud', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { conductor, solicitudId, viaje } = await viajeAsignado(app);

  const repetida = await peticion(app.baseUrl, '/viajes', {
    method: 'POST', token: conductor.token, body: { solicitudId },
  });
  assert.equal(repetida.estado, 201);
  assert.equal(repetida.cuerpo.reutilizado, true);
  assert.equal(repetida.cuerpo.viaje.id, viaje.id);
});

test('M6: autorización por recurso y por rol en los endpoints de viajes', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { administrador, cliente, conductor, viaje } = await viajeAsignado(app);
  const intruso = await sesionPasajero(app);
  const operador = await sesionOperador(app);
  const otroChofer = await conductorListo(app, administrador.token,
    { latitud: -34.9, longitud: -58.9 });

  // Un tercero no ve el viaje.
  const ajeno = await peticion(app.baseUrl, `/viajes/${viaje.id}`, { token: intruso.token });
  assert.equal(ajeno.estado, 403);
  assert.equal(ajeno.cuerpo.error.codigo, 'VIAJE_AJENO');

  // Un operador sí.
  const deOperador = await peticion(app.baseUrl, `/viajes/${viaje.id}`, { token: operador.token });
  assert.equal(deOperador.estado, 200);

  // El cliente no puede declarar el arribo: es del conductor.
  const arriboCliente = await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: cliente.token,
  });
  assert.equal(arriboCliente.estado, 403);
  assert.equal(arriboCliente.cuerpo.error.codigo, 'ROL_INSUFICIENTE');

  // Otro conductor tampoco.
  const arriboAjeno = await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: otroChofer.token,
  });
  assert.equal(arriboAjeno.estado, 403);
  assert.equal(arriboAjeno.cuerpo.error.codigo, 'VIAJE_AJENO');

  // El conductor no puede emitir el código: es del cliente.
  const codigoConductor = await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: conductor.token,
  });
  assert.equal(codigoConductor.estado, 403);

  // El cliente no puede usar la cancelación de operador.
  const cancelacionIndebida = await peticion(app.baseUrl,
    `/viajes/${viaje.id}/cancelacion-operador`, {
      method: 'POST', token: cliente.token, body: { motivo: 'Quiero cancelar igual' },
    });
  assert.equal(cancelacionIndebida.estado, 403);

  // Sin autenticación, 401.
  const sinToken = await peticion(app.baseUrl, `/viajes/${viaje.id}`);
  assert.equal(sinToken.estado, 401);

  // Un viaje inexistente, 404.
  const inexistente = await peticion(app.baseUrl, `/viajes/${randomUUID()}`, {
    token: operador.token,
  });
  assert.equal(inexistente.estado, 404);
  assert.equal(inexistente.cuerpo.error.codigo, 'VIAJE_NO_ENCONTRADO');
});

test('M6: la validación rechaza campos desconocidos y cuerpos mal formados', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const contexto = await viajeAsignado(app);
  await iniciarViaje(app, contexto);

  const desconocido = await peticion(app.baseUrl,
    `/viajes/${contexto.viaje.id}/finalizacion`, {
      method: 'POST', token: contexto.conductor.token,
      body: { distanciaMetros: 100, propina: 500 },
    });
  assert.equal(desconocido.estado, 400);
  assert.equal(desconocido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const malFormado = await peticion(app.baseUrl,
    `/viajes/${contexto.viaje.id}/finalizacion`, {
      method: 'POST', token: contexto.conductor.token,
      body: { distanciaMetros: 'mucho' },
    });
  assert.equal(malFormado.estado, 400);
});

test('M6: el viaje activo se consulta desde ambos lados', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);

  for (const sesion of [cliente, conductor]) {
    const activo = await peticion(app.baseUrl, '/viajes/me/activo', { token: sesion.token });
    assert.equal(activo.estado, 200);
    assert.equal(activo.cuerpo.viaje.id, viaje.id);
  }

  await peticion(app.baseUrl, `/viajes/${viaje.id}/cancelacion-cliente`, {
    method: 'POST', token: cliente.token, body: { motivo: 'Ya no necesito el viaje' },
  });

  const despues = await peticion(app.baseUrl, '/viajes/me/activo', { token: cliente.token });
  assert.equal(despues.cuerpo.viaje, null);
});

test('SSE: el flujo entrega snapshot y las transiciones en vivo', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);

  const lectura = leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
    token: cliente.token,
    esperados: 3,
  });

  // Se le da tiempo a la suscripción antes de provocar las transiciones.
  await new Promise((resolver) => setTimeout(resolver, 150));
  await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });
  await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: cliente.token,
  });

  const { estado, contentType, eventos } = await lectura;
  assert.equal(estado, 200);
  assert.match(contentType, /text\/event-stream/);
  assert.equal(eventos[0].tipo, 'snapshot');
  assert.equal(eventos[0].datos.id, viaje.id);
  assert.equal(eventos[0].datos.estado, 'asignado');
  assert.deepEqual(eventos.slice(1).map((e) => e.tipo), ['conductor_arribo', 'codigo_emitido']);
  assert.deepEqual(eventos.slice(1).map((e) => e.id), [2, 3]);
});

test('SSE: Last-Event-ID recupera lo que el cliente se perdió', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const contexto = await viajeAsignado(app);
  const { cliente, conductor, viaje } = contexto;

  // Transiciones que ocurren mientras el cliente está desconectado.
  await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });
  await peticion(app.baseUrl, `/viajes/${viaje.id}/codigo-verificacion`, {
    method: 'POST', token: cliente.token,
  });

  // Se reconecta diciendo que vio hasta la secuencia 1.
  const { eventos } = await leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
    token: cliente.token,
    lastEventId: 1,
    esperados: 3,
  });

  assert.equal(eventos[0].tipo, 'snapshot');
  assert.equal(eventos[0].datos.estado, 'arribado', 'el snapshot refleja el estado actual');
  assert.deepEqual(eventos.slice(1).map((e) => e.id), [2, 3]);
  assert.deepEqual(eventos.slice(1).map((e) => e.tipo), ['conductor_arribo', 'codigo_emitido']);
});

test('SSE: un tercero no puede suscribirse al viaje', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { viaje } = await viajeAsignado(app);
  const intruso = await sesionPasajero(app);

  const { estado, cuerpo } = await leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
    token: intruso.token,
    esperados: 1,
  });

  assert.equal(estado, 403);
  assert.equal(cuerpo.error.codigo, 'VIAJE_AJENO');
});

test('RF-8.3: el inicio con token QR funciona de punta a punta y el token no se filtra',
  async (t) => {
    const app = await crearAppDePrueba();
    t.after(() => app.cerrar());

    const { cliente, conductor, viaje } = await viajeAsignado(app);
    await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
      method: 'POST', token: conductor.token,
    });

    // La emisión viaja por el caso de dominio (M8 la expondrá como QR más adelante).
    const emision = await app.casosViajes.emitirTokenQr({
      actor: { id: cliente.usuario.id, rol: 'pasajero' },
      viajeId: viaje.id,
    });
    assert.equal(emision.viajeId, viaje.id);
    assert.match(emision.token, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(emision.expiraEn);

    // El flujo SSE queda abierto durante la emisión y el inicio: nada debe publicar el token.
    const lectura = leerEventos(app.baseUrl, `/viajes/${viaje.id}/eventos`, {
      token: cliente.token,
      esperados: 3, // snapshot, conductor_arribo y viaje_iniciado
    });
    await new Promise((resolver) => setTimeout(resolver, 150));

    const inicio = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
      method: 'POST', token: conductor.token, body: { qrToken: emision.token },
    });
    assert.equal(inicio.estado, 200, JSON.stringify(inicio.cuerpo));
    assert.equal(inicio.cuerpo.viaje.estado, 'en_curso');
    assert.equal(inicio.cuerpo.viaje.codigoEmitido, false, 'el QR no exige el código');

    // El token nunca vuelve a aparecer, ni en la respuesta del inicio ni en superficies de
    // lectura ni en los eventos SSE.
    const superficies = [
      JSON.stringify(inicio.cuerpo),
      JSON.stringify((await peticion(app.baseUrl, `/viajes/${viaje.id}`, {
        token: conductor.token,
      })).cuerpo),
      JSON.stringify((await peticion(app.baseUrl, `/viajes/${viaje.id}`, {
        token: cliente.token,
      })).cuerpo),
      JSON.stringify((await peticion(app.baseUrl, `/viajes/${viaje.id}/transiciones`, {
        token: cliente.token,
      })).cuerpo),
      JSON.stringify((await peticion(app.baseUrl, '/viajes/me/activo', {
        token: cliente.token,
      })).cuerpo),
    ];
    for (const superficie of superficies) {
      assert.ok(!superficie.includes(emision.token), 'el token QR no debe filtrarse');
    }

    const { eventos } = await lectura;
    assert.ok(eventos.some((evento) => evento.tipo === 'viaje_iniciado'));
    for (const evento of eventos) {
      assert.ok(!JSON.stringify(evento).includes(emision.token));
    }
  });

test('RF-8.3: la validación del inicio exige exactamente una prueba', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { conductor, viaje } = await viajeAsignado(app);
  await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });

  const sinPrueba = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, body: {},
  });
  assert.equal(sinPrueba.estado, 400, JSON.stringify(sinPrueba.cuerpo));
  assert.equal(sinPrueba.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const ambas = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { codigoVerificacion: '123456', qrToken: generarTokenQr() },
  });
  assert.equal(ambas.estado, 400);
  assert.equal(ambas.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const malFormado = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, body: { qrToken: 'corto' },
  });
  assert.equal(malFormado.estado, 400);

  const desconocido = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token,
    body: { qrToken: generarTokenQr(), extra: true },
  });
  assert.equal(desconocido.estado, 400);

  // Un token bien formado pero inexistente llega al dominio y responde QR_NO_VALIDO.
  const inexistente = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, body: { qrToken: generarTokenQr() },
  });
  assert.equal(inexistente.estado, 400, JSON.stringify(inexistente.cuerpo));
  assert.equal(inexistente.cuerpo.error.codigo, 'QR_NO_VALIDO');

  // El viaje sigue arribado: ninguno de los rechazos consumió nada ni avanzó el estado.
  const detalle = await peticion(app.baseUrl, `/viajes/${viaje.id}`, {
    token: conductor.token,
  });
  assert.equal(detalle.cuerpo.viaje.estado, 'arribado');
});

test('RF-8.3: un token QR ya consumido responde QR_NO_VALIDO por HTTP', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { cliente, conductor, viaje } = await viajeAsignado(app);
  await peticion(app.baseUrl, `/viajes/${viaje.id}/arribo`, {
    method: 'POST', token: conductor.token,
  });

  const emision = await app.casosViajes.emitirTokenQr({
    actor: { id: cliente.usuario.id, rol: 'pasajero' },
    viajeId: viaje.id,
  });
  const consumido = await app.repositorios.viajes.consumirTokenQr({
    viajeId: viaje.id,
    tokenHash: hashearTokenQr(emision.token),
    ahora: new Date(),
  });
  assert.equal(consumido, true);

  const inicio = await peticion(app.baseUrl, `/viajes/${viaje.id}/inicio`, {
    method: 'POST', token: conductor.token, body: { qrToken: emision.token },
  });
  assert.equal(inicio.estado, 400, JSON.stringify(inicio.cuerpo));
  assert.equal(inicio.cuerpo.error.codigo, 'QR_NO_VALIDO');

  const detalle = await peticion(app.baseUrl, `/viajes/${viaje.id}`, {
    token: conductor.token,
  });
  assert.equal(detalle.cuerpo.viaje.estado, 'arribado');
});
