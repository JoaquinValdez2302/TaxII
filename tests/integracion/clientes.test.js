import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearServicioViajesMemoria } from '../../src/infra/memoria/clientes/servicioViajesMemoria.js';
import { crearServicioViajesNoDisponible } from '../../src/infra/clientes/servicioViajesNoDisponible.js';
import {
  crearAppDePrueba,
  peticion,
  registrarYEntrar,
} from '../ayudas/app.js';

async function crearClienteConPerfil(app, email, datos = {}) {
  const sesion = await registrarYEntrar(app, { email });
  const perfil = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: datos,
  });
  return { ...sesion, perfil };
}

test('crea, consulta y actualiza el perfil compuesto con identidad', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sesion = await registrarYEntrar(app, { email: 'perfil@ejemplo.com' });

  const sinPerfil = await peticion(app.baseUrl, '/clientes/me', {
    token: sesion.token,
  });
  assert.equal(sinPerfil.estado, 404);
  assert.equal(sinPerfil.cuerpo.error.codigo, 'PERFIL_NO_ENCONTRADO');

  const creado = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: { telefono: '+54 11 5555-1234', fechaNacimiento: '1990-01-02' },
  });

  assert.equal(creado.estado, 200);
  assert.equal(creado.cuerpo.usuario.email, 'perfil@ejemplo.com');
  assert.equal(creado.cuerpo.usuario.rol, 'pasajero');
  assert.equal(creado.cuerpo.perfil.telefono, '+54 11 5555-1234');
  assert.equal(creado.cuerpo.perfil.fechaNacimiento, '1990-01-02');
  assert.equal(creado.cuerpo.perfil.usuarioId, sesion.usuario.id);

  const id = creado.cuerpo.perfil.id;
  const actualizado = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: { telefono: '+54 11 5555-9999' },
  });

  assert.equal(actualizado.estado, 200);
  assert.equal(actualizado.cuerpo.perfil.id, id);
  assert.equal(actualizado.cuerpo.perfil.telefono, '+54 11 5555-9999');
  assert.equal(actualizado.cuerpo.perfil.fechaNacimiento, null);

  const estado = await peticion(app.baseUrl, '/clientes/me/estado-cuenta', {
    token: sesion.token,
  });
  assert.equal(estado.estado, 200);
  assert.deepEqual(estado.cuerpo, {
    usuarioId: sesion.usuario.id,
    estado: 'activo',
    bloqueado: false,
    perfilExiste: true,
  });
});

test('el alta de perfil es idempotente', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sesion = await registrarYEntrar(app, { email: 'idempotente@ejemplo.com' });
  const clave = randomUUID();
  const encabezados = { 'Idempotency-Key': clave };
  const cuerpo = { telefono: '+54 11 4444-1111' };

  const primero = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    headers: encabezados,
    body: cuerpo,
  });
  const segundo = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    headers: encabezados,
    body: cuerpo,
  });

  assert.equal(primero.estado, 200);
  assert.equal(segundo.estado, 200);
  assert.equal(segundo.encabezados.get('idempotent-replayed'), 'true');
  assert.deepEqual(segundo.cuerpo, primero.cuerpo);
  assert.equal(app.repositorios.clientes.perfiles.cantidad(), 1);
});

test('gestiona direcciones frecuentes con idempotencia y validación', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { token } = await crearClienteConPerfil(app, 'direcciones@ejemplo.com');
  const clave = randomUUID();
  const datos = {
    etiqueta: 'Casa',
    direccion: 'Av. Siempre Viva 742',
    tipo: 'origen',
    latitud: -34.6,
    longitud: -58.4,
  };

  const creada = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': clave },
    body: datos,
  });
  assert.equal(creada.estado, 201);
  assert.equal(creada.cuerpo.direccion.etiqueta, 'Casa');

  const repetida = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': clave },
    body: datos,
  });
  assert.equal(repetida.estado, 201);
  assert.equal(repetida.encabezados.get('idempotent-replayed'), 'true');
  assert.equal(repetida.cuerpo.direccion.id, creada.cuerpo.direccion.id);

  const duplicada = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': randomUUID() },
    body: { ...datos, etiqueta: 'casa' },
  });
  assert.equal(duplicada.estado, 409);
  assert.equal(duplicada.cuerpo.error.codigo, 'DIRECCION_ETIQUETA_DUPLICADA');

  const coordenadasInvalidas = await peticion(app.baseUrl, '/clientes/me/direcciones', {
    method: 'POST',
    token,
    body: { etiqueta: 'Otra', direccion: 'Calle 2', latitud: -34.6 },
  });
  assert.equal(coordenadasInvalidas.estado, 400);
  assert.equal(coordenadasInvalidas.cuerpo.error.codigo, 'COORDENADAS_INVALIDAS');

  const listado = await peticion(app.baseUrl, '/clientes/me/direcciones', { token });
  assert.equal(listado.estado, 200);
  assert.equal(listado.cuerpo.direcciones.length, 1);

  const actualizada = await peticion(
    app.baseUrl,
    `/clientes/me/direcciones/${creada.cuerpo.direccion.id}`,
    {
      method: 'PATCH',
      token,
      body: { etiqueta: 'Trabajo', favorita: true },
    },
  );
  assert.equal(actualizada.estado, 200);
  assert.equal(actualizada.cuerpo.direccion.etiqueta, 'Trabajo');
  assert.equal(actualizada.cuerpo.direccion.favorita, true);
  assert.equal(actualizada.cuerpo.direccion.latitud, -34.6);

  const sinCoordenadas = await peticion(
    app.baseUrl,
    `/clientes/me/direcciones/${creada.cuerpo.direccion.id}`,
    {
      method: 'PATCH',
      token,
      body: { latitud: null, longitud: null },
    },
  );
  assert.equal(sinCoordenadas.estado, 200);
  assert.equal(sinCoordenadas.cuerpo.direccion.latitud, null);
  assert.equal(sinCoordenadas.cuerpo.direccion.longitud, null);

  const eliminada = await peticion(
    app.baseUrl,
    `/clientes/me/direcciones/${creada.cuerpo.direccion.id}`,
    { method: 'DELETE', token },
  );
  assert.equal(eliminada.estado, 204);

  const listadoFinal = await peticion(app.baseUrl, '/clientes/me/direcciones', { token });
  assert.deepEqual(listadoFinal.cuerpo.direcciones, []);
});

test('devuelve y actualiza preferencias del cliente', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const { token } = await crearClienteConPerfil(app, 'preferencias@ejemplo.com');

  const iniciales = await peticion(app.baseUrl, '/clientes/me/preferencias', { token });
  assert.equal(iniciales.estado, 200);
  assert.equal(iniciales.cuerpo.preferencias.tipoVehiculo, 'cualquiera');
  assert.equal(iniciales.cuerpo.preferencias.canalComunicacion, 'email');

  const actualizadas = await peticion(app.baseUrl, '/clientes/me/preferencias', {
    method: 'PUT',
    token,
    body: {
      tipoVehiculo: 'moto',
      canalComunicacion: 'sms',
      requiereAccesibilidad: true,
      detalleAccesibilidad: 'Silla de ruedas',
    },
  });
  assert.equal(actualizadas.estado, 200);
  assert.equal(actualizadas.cuerpo.preferencias.tipoVehiculo, 'moto');
  assert.equal(actualizadas.cuerpo.preferencias.canalComunicacion, 'sms');
  assert.equal(actualizadas.cuerpo.preferencias.detalleAccesibilidad, 'Silla de ruedas');
});

test('consulta historial y califica un viaje finalizado con el servicio de viajes inyectado', async (t) => {
  const servicioViajes = crearServicioViajesMemoria();
  const app = await crearAppDePrueba({}, { servicioViajes });
  t.after(() => app.cerrar());

  const { token, usuario } = await crearClienteConPerfil(app, 'viajes@ejemplo.com');
  const viajeId = randomUUID();
  const conductorId = randomUUID();

  servicioViajes.agregarViaje({
    id: viajeId,
    usuarioId: usuario.id,
    conductorId,
    estado: 'finalizado',
    finalizadoEn: new Date('2026-01-05T10:00:00.000Z'),
  });

  const historial = await peticion(app.baseUrl, '/clientes/me/viajes?limite=10', { token });
  assert.equal(historial.estado, 200);
  assert.equal(historial.cuerpo.viajes.length, 1);
  assert.equal(historial.cuerpo.viajes[0].id, viajeId);

  const calificacion = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
    method: 'POST',
    token,
    headers: { 'Idempotency-Key': randomUUID() },
    body: { viajeId, puntaje: 5, comentario: 'Muy bien' },
  });
  assert.equal(calificacion.estado, 201);
  assert.equal(calificacion.cuerpo.calificacion.conductorId, conductorId);
  assert.equal(calificacion.cuerpo.calificacion.puntaje, 5);

  const duplicada = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
    method: 'POST',
    token,
    body: { viajeId, puntaje: 4 },
  });
  assert.equal(duplicada.estado, 409);
  assert.equal(duplicada.cuerpo.error.codigo, 'CALIFICACION_DUPLICADA');

  const listado = await peticion(app.baseUrl, '/clientes/me/calificaciones', { token });
  assert.equal(listado.estado, 200);
  assert.equal(listado.cuerpo.calificaciones.length, 1);
});

// Desde M6 el servicio de viajes viene siempre cableado, así que el 503 ya no se alcanza con
// la composición por defecto. El adaptador `servicioViajesNoDisponible` sigue existiendo para
// una composición sin M6, y se inyecta acá para que esa rama conserve cobertura en lugar de
// volverse código muerto sin que nadie lo note.
test('responde 503 cuando el servicio de viajes no está disponible', async (t) => {
  const app = await crearAppDePrueba({}, {
    servicioViajes: crearServicioViajesNoDisponible(),
  });
  t.after(() => app.cerrar());

  const { token } = await crearClienteConPerfil(app, 'sin-viajes@ejemplo.com');

  const historial = await peticion(app.baseUrl, '/clientes/me/viajes', { token });
  assert.equal(historial.estado, 503);
  assert.equal(historial.cuerpo.error.codigo, 'DEPENDENCIA_NO_DISPONIBLE');

  const calificacion = await peticion(app.baseUrl, '/clientes/me/calificaciones', {
    method: 'POST',
    token,
    body: { viajeId: randomUUID(), puntaje: 5 },
  });
  assert.equal(calificacion.estado, 503);
  assert.equal(calificacion.cuerpo.error.codigo, 'DEPENDENCIA_NO_DISPONIBLE');
});

test('rechaza campos desconocidos y datos inválidos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const sesion = await registrarYEntrar(app, { email: 'validacion@ejemplo.com' });

  const campoExtra = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: { telefono: '+54 11 5555-1234', esAdmin: true },
  });
  assert.equal(campoExtra.estado, 400);
  assert.equal(campoExtra.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const telefonoInvalido = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: { telefono: 'abc' },
  });
  assert.equal(telefonoInvalido.estado, 400);
  assert.equal(telefonoInvalido.cuerpo.error.codigo, 'TELEFONO_INVALIDO');

  const fechaFutura = await peticion(app.baseUrl, '/clientes/me', {
    method: 'PUT',
    token: sesion.token,
    body: { fechaNacimiento: '2999-01-01' },
  });
  assert.equal(fechaFutura.estado, 400);
  assert.equal(fechaFutura.cuerpo.error.codigo, 'FECHA_NACIMIENTO_INVALIDA');

  const limiteInvalido = await peticion(app.baseUrl, '/clientes/me/viajes?limite=0', {
    token: sesion.token,
  });
  assert.equal(limiteInvalido.estado, 400);
  assert.equal(limiteInvalido.cuerpo.error.codigo, 'DATOS_INVALIDOS');
});
