import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearRepositorioClientesMemoria } from '../../../src/infra/memoria/clientes/repositorioClientesMemoria.js';
import { crearRepositorioDireccionesMemoria } from '../../../src/infra/memoria/clientes/repositorioDireccionesMemoria.js';
import { crearRepositorioPreferenciasMemoria } from '../../../src/infra/memoria/clientes/repositorioPreferenciasMemoria.js';
import { crearRepositorioCalificacionesMemoria } from '../../../src/infra/memoria/clientes/repositorioCalificacionesMemoria.js';
import { crearServicioViajesMemoria } from '../../../src/infra/memoria/clientes/servicioViajesMemoria.js';
import {
  crearOActualizarPerfil,
  crearObtenerEstadoCuenta,
  crearObtenerPerfil,
} from '../../../src/dominio/clientes/casos-uso/perfil.js';
import {
  crearActualizarDireccion,
  crearDireccion,
  crearEliminarDireccion,
  crearListarDirecciones,
} from '../../../src/dominio/clientes/casos-uso/direcciones.js';
import {
  crearActualizarPreferencias,
  crearObtenerPreferencias,
} from '../../../src/dominio/clientes/casos-uso/preferencias.js';
import { crearListarHistorialViajes } from '../../../src/dominio/clientes/casos-uso/historial.js';
import {
  crearCalificarConductor,
  crearListarCalificaciones,
} from '../../../src/dominio/clientes/casos-uso/calificaciones.js';

function crearContexto({ viajes = [] } = {}) {
  const usuarios = new Map();
  let ahora = new Date('2026-01-01T10:00:00.000Z');

  const reloj = {
    ahora: () => ahora,
    avanzar(ms) {
      ahora = new Date(ahora.getTime() + ms);
    },
  };

  const repositorios = {
    perfiles: crearRepositorioClientesMemoria(),
    direcciones: crearRepositorioDireccionesMemoria(),
    preferencias: crearRepositorioPreferenciasMemoria(),
    calificaciones: crearRepositorioCalificacionesMemoria(),
  };

  const servicioIdentidad = {
    async obtenerUsuario(usuarioId) {
      return usuarios.get(usuarioId) ?? null;
    },
  };

  return {
    usuarios,
    reloj,
    repositorios,
    servicioIdentidad,
    servicioViajes: crearServicioViajesMemoria(viajes),
  };
}

function crearUsuario(contexto, { rol = 'pasajero', estado = 'activo', id = randomUUID() } = {}) {
  const usuario = {
    id,
    email: `${id}@test.local`,
    nombre: 'Persona de prueba',
    rol,
    estado,
    creadoEn: contexto.reloj.ahora(),
  };
  contexto.usuarios.set(id, usuario);
  return usuario;
}

function crearCasos(contexto) {
  const comun = {
    repositorioClientes: contexto.repositorios.perfiles,
    servicioIdentidad: contexto.servicioIdentidad,
  };

  return {
    crearOActualizarPerfil: crearOActualizarPerfil({ ...comun, reloj: contexto.reloj }),
    obtenerPerfil: crearObtenerPerfil(comun),
    obtenerEstadoCuenta: crearObtenerEstadoCuenta(comun),
    listarDirecciones: crearListarDirecciones({
      ...comun,
      repositorioDirecciones: contexto.repositorios.direcciones,
    }),
    crearDireccion: crearDireccion({
      ...comun,
      repositorioDirecciones: contexto.repositorios.direcciones,
      reloj: contexto.reloj,
    }),
    actualizarDireccion: crearActualizarDireccion({
      ...comun,
      repositorioDirecciones: contexto.repositorios.direcciones,
      reloj: contexto.reloj,
    }),
    eliminarDireccion: crearEliminarDireccion({
      ...comun,
      repositorioDirecciones: contexto.repositorios.direcciones,
    }),
    obtenerPreferencias: crearObtenerPreferencias({
      ...comun,
      repositorioPreferencias: contexto.repositorios.preferencias,
    }),
    actualizarPreferencias: crearActualizarPreferencias({
      ...comun,
      repositorioPreferencias: contexto.repositorios.preferencias,
      reloj: contexto.reloj,
    }),
    listarHistorialViajes: crearListarHistorialViajes({
      servicioViajes: contexto.servicioViajes,
    }),
    calificarConductor: crearCalificarConductor({
      ...comun,
      repositorioCalificaciones: contexto.repositorios.calificaciones,
      servicioViajes: contexto.servicioViajes,
      reloj: contexto.reloj,
    }),
    listarCalificaciones: crearListarCalificaciones({
      ...comun,
      repositorioCalificaciones: contexto.repositorios.calificaciones,
    }),
  };
}

test('crea y actualiza el perfil conservando id y fecha de creación', async () => {
  const contexto = crearContexto();
  const casos = crearCasos(contexto);
  const actor = crearUsuario(contexto);

  const creado = await casos.crearOActualizarPerfil({
    actor,
    datos: { telefono: '+54 11 5555-1234', fechaNacimiento: '1990-01-02' },
  });

  assert.equal(creado.usuario.id, actor.id);
  assert.equal(creado.perfil.telefono, '+54 11 5555-1234');
  assert.equal(creado.perfil.fechaNacimiento, '1990-01-02');

  const id = creado.perfil.id;
  const creadoEn = creado.perfil.creadoEn;
  contexto.reloj.avanzar(60_000);

  const actualizado = await casos.crearOActualizarPerfil({
    actor,
    datos: { telefono: '+54 11 5555-9999' },
  });

  assert.equal(actualizado.perfil.id, id);
  assert.equal(actualizado.perfil.creadoEn, creadoEn);
  assert.equal(actualizado.perfil.telefono, '+54 11 5555-9999');
  assert.equal(actualizado.perfil.fechaNacimiento, null);
  assert.equal(contexto.repositorios.perfiles.cantidad(), 1);

  const consultado = await casos.obtenerPerfil({ actor, usuarioId: actor.id });
  assert.equal(consultado.perfil.id, id);
});

test('el estado de cuenta se compone con identidad y respeta la autorización', async () => {
  const contexto = crearContexto();
  const casos = crearCasos(contexto);
  const pasajero = crearUsuario(contexto);
  const operador = crearUsuario(contexto, { rol: 'operador' });
  const otroPasajero = crearUsuario(contexto);

  await casos.crearOActualizarPerfil({ actor: pasajero, datos: {} });

  const propio = await casos.obtenerEstadoCuenta({ actor: pasajero });
  assert.deepEqual(propio, {
    usuarioId: pasajero.id,
    estado: 'activo',
    bloqueado: false,
    perfilExiste: true,
  });

  pasajero.estado = 'bloqueado';
  const ajeno = await casos.obtenerEstadoCuenta({
    actor: operador,
    usuarioId: pasajero.id,
  });
  assert.equal(ajeno.estado, 'bloqueado');
  assert.equal(ajeno.bloqueado, true);

  await assert.rejects(
    casos.obtenerEstadoCuenta({ actor: otroPasajero, usuarioId: pasajero.id }),
    { codigo: 'NO_PUEDE_VER_CLIENTE' },
  );
});

test('gestiona direcciones frecuentes, etiquetas y acceso por cliente', async () => {
  const contexto = crearContexto();
  const casos = crearCasos(contexto);
  const pasajero = crearUsuario(contexto);
  const otroPasajero = crearUsuario(contexto);

  await casos.crearOActualizarPerfil({ actor: pasajero, datos: {} });
  await casos.crearOActualizarPerfil({ actor: otroPasajero, datos: {} });

  const creada = await casos.crearDireccion({
    actor: pasajero,
    datos: {
      etiqueta: 'Casa',
      direccion: 'Av. Siempre Viva 742',
      tipo: 'origen',
      latitud: -34.6,
      longitud: -58.4,
    },
  });

  assert.equal(creada.direccion.etiqueta, 'Casa');
  assert.equal(creada.direccion.tipo, 'origen');

  await assert.rejects(
    casos.crearDireccion({
      actor: pasajero,
      datos: { etiqueta: 'casa', direccion: 'Otra dirección' },
    }),
    { codigo: 'DIRECCION_ETIQUETA_DUPLICADA' },
  );

  const actualizada = await casos.actualizarDireccion({
    actor: pasajero,
    direccionId: creada.direccion.id,
    datos: { etiqueta: 'Trabajo', favorita: true, longitud: -58.5 },
  });
  assert.equal(actualizada.direccion.etiqueta, 'Trabajo');
  assert.equal(actualizada.direccion.favorita, true);
  assert.equal(actualizada.direccion.latitud, -34.6);
  assert.equal(actualizada.direccion.longitud, -58.5);

  await assert.rejects(
    casos.actualizarDireccion({
      actor: otroPasajero,
      direccionId: creada.direccion.id,
      datos: { etiqueta: 'Ajena' },
    }),
    { codigo: 'DIRECCION_NO_ENCONTRADA' },
  );

  const listado = await casos.listarDirecciones({ actor: pasajero });
  assert.equal(listado.direcciones.length, 1);

  await casos.eliminarDireccion({ actor: pasajero, direccionId: creada.direccion.id });
  await assert.rejects(
    casos.eliminarDireccion({ actor: pasajero, direccionId: creada.direccion.id }),
    { codigo: 'DIRECCION_NO_ENCONTRADA' },
  );
});

test('limita la cantidad de direcciones frecuentes por cliente', async () => {
  const contexto = crearContexto();
  const casos = crearCasos(contexto);
  const pasajero = crearUsuario(contexto);
  await casos.crearOActualizarPerfil({ actor: pasajero, datos: {} });

  for (let indice = 1; indice <= 20; indice += 1) {
    await casos.crearDireccion({
      actor: pasajero,
      datos: { etiqueta: `Dirección ${indice}`, direccion: `Calle ${indice}` },
    });
  }

  await assert.rejects(
    casos.crearDireccion({
      actor: pasajero,
      datos: { etiqueta: 'Dirección 21', direccion: 'Calle 21' },
    }),
    { codigo: 'DIRECCION_LIMITE_ALCANZADO' },
  );
});

test('devuelve preferencias por defecto y las actualiza', async () => {
  const contexto = crearContexto();
  const casos = crearCasos(contexto);
  const pasajero = crearUsuario(contexto);
  await casos.crearOActualizarPerfil({ actor: pasajero, datos: {} });

  const iniciales = await casos.obtenerPreferencias({ actor: pasajero });
  assert.equal(iniciales.preferencias.tipoVehiculo, 'cualquiera');
  assert.equal(iniciales.preferencias.canalComunicacion, 'email');
  assert.equal(iniciales.preferencias.requiereAccesibilidad, false);

  const actualizadas = await casos.actualizarPreferencias({
    actor: pasajero,
    datos: {
      tipoVehiculo: 'auto',
      canalComunicacion: 'push',
      requiereAccesibilidad: true,
      detalleAccesibilidad: '  Silla de ruedas  ',
    },
  });
  assert.equal(actualizadas.preferencias.tipoVehiculo, 'auto');
  assert.equal(actualizadas.preferencias.canalComunicacion, 'push');
  assert.equal(actualizadas.preferencias.detalleAccesibilidad, 'Silla de ruedas');

  const sinAccesibilidad = await casos.actualizarPreferencias({
    actor: pasajero,
    datos: { requiereAccesibilidad: false },
  });
  assert.equal(sinAccesibilidad.preferencias.requiereAccesibilidad, false);
  assert.equal(sinAccesibilidad.preferencias.detalleAccesibilidad, null);
});

test('lista el historial de viajes del cliente con paginación', async () => {
  const contexto = crearContexto({
    viajes: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        usuarioId: 'pasajero-1',
        conductorId: 'conductor-1',
        estado: 'finalizado',
        finalizadoEn: new Date('2026-01-03T10:00:00.000Z'),
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        usuarioId: 'pasajero-1',
        conductorId: 'conductor-1',
        estado: 'finalizado',
        finalizadoEn: new Date('2026-01-01T10:00:00.000Z'),
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        usuarioId: 'pasajero-1',
        conductorId: 'conductor-1',
        estado: 'finalizado',
        finalizadoEn: new Date('2026-01-02T10:00:00.000Z'),
      },
      {
        id: '44444444-4444-4444-8444-444444444444',
        usuarioId: 'pasajero-2',
        conductorId: 'conductor-2',
        estado: 'finalizado',
        finalizadoEn: new Date('2026-01-04T10:00:00.000Z'),
      },
    ],
  });
  const casos = crearCasos(contexto);
  const actor = { id: 'pasajero-1', rol: 'pasajero' };

  const primera = await casos.listarHistorialViajes({ actor, limite: 2 });
  assert.deepEqual(
    primera.viajes.map((viaje) => viaje.id),
    [
      '11111111-1111-4111-8111-111111111111',
      '33333333-3333-4333-8333-333333333333',
    ],
  );
  assert.equal(primera.siguienteCursor, '2');

  const segunda = await casos.listarHistorialViajes({
    actor,
    limite: 2,
    cursor: primera.siguienteCursor,
  });
  assert.deepEqual(
    segunda.viajes.map((viaje) => viaje.id),
    ['22222222-2222-4222-8222-222222222222'],
  );
  assert.equal(segunda.siguienteCursor, null);

  await assert.rejects(
    casos.listarHistorialViajes({ actor, limite: 0 }),
    { codigo: 'LIMITE_INVALIDO' },
  );
});

test('califica un viaje finalizado propio y evita duplicados', async () => {
  const contexto = crearContexto();
  const casos = crearCasos(contexto);
  const pasajero = crearUsuario(contexto);
  await casos.crearOActualizarPerfil({ actor: pasajero, datos: {} });

  const viajeFinalizado = {
    id: '11111111-1111-4111-8111-111111111111',
    usuarioId: pasajero.id,
    conductorId: '22222222-2222-4222-8222-222222222222',
    estado: 'finalizado',
    finalizadoEn: new Date('2026-01-01T09:00:00.000Z'),
  };
  contexto.servicioViajes.agregarViaje(viajeFinalizado);

  const calificacion = await casos.calificarConductor({
    actor: pasajero,
    datos: { viajeId: viajeFinalizado.id, puntaje: 5, comentario: '  Excelente  ' },
  });

  assert.equal(calificacion.calificacion.conductorId, viajeFinalizado.conductorId);
  assert.equal(calificacion.calificacion.puntaje, 5);
  assert.equal(calificacion.calificacion.comentario, 'Excelente');

  await assert.rejects(
    casos.calificarConductor({
      actor: pasajero,
      datos: { viajeId: viajeFinalizado.id, puntaje: 4 },
    }),
    { codigo: 'CALIFICACION_DUPLICADA' },
  );

  const listado = await casos.listarCalificaciones({ actor: pasajero });
  assert.equal(listado.calificaciones.length, 1);
});

test('rechaza calificaciones de viajes ajenos, inexistentes o no finalizados', async () => {
  const contexto = crearContexto();
  const casos = crearCasos(contexto);
  const pasajero = crearUsuario(contexto);
  await casos.crearOActualizarPerfil({ actor: pasajero, datos: {} });

  await assert.rejects(
    casos.calificarConductor({
      actor: pasajero,
      datos: { viajeId: '11111111-1111-4111-8111-111111111111', puntaje: 5 },
    }),
    { codigo: 'VIAJE_NO_ENCONTRADO' },
  );

  contexto.servicioViajes.agregarViaje({
    id: '22222222-2222-4222-8222-222222222222',
    usuarioId: 'otro-pasajero',
    conductorId: 'conductor',
    estado: 'finalizado',
  });

  await assert.rejects(
    casos.calificarConductor({
      actor: pasajero,
      datos: { viajeId: '22222222-2222-4222-8222-222222222222', puntaje: 5 },
    }),
    { codigo: 'VIAJE_NO_PERTENECE_AL_CLIENTE' },
  );

  contexto.servicioViajes.agregarViaje({
    id: '33333333-3333-4333-8333-333333333333',
    usuarioId: pasajero.id,
    conductorId: 'conductor',
    estado: 'en_curso',
  });

  await assert.rejects(
    casos.calificarConductor({
      actor: pasajero,
      datos: { viajeId: '33333333-3333-4333-8333-333333333333', puntaje: 5 },
    }),
    { codigo: 'VIAJE_NO_FINALIZADO' },
  );
});

test('exige perfil para direcciones, preferencias y calificaciones', async () => {
  const contexto = crearContexto();
  const casos = crearCasos(contexto);
  const pasajero = crearUsuario(contexto);

  await assert.rejects(casos.listarDirecciones({ actor: pasajero }), {
    codigo: 'PERFIL_NO_ENCONTRADO',
  });
  await assert.rejects(casos.obtenerPreferencias({ actor: pasajero }), {
    codigo: 'PERFIL_NO_ENCONTRADO',
  });
  await assert.rejects(casos.listarCalificaciones({ actor: pasajero }), {
    codigo: 'PERFIL_NO_ENCONTRADO',
  });
});
