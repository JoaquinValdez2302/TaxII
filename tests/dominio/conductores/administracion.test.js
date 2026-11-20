import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearCasosConductores } from '../../../src/dominio/conductores/servicio.js';
import { Conductor, Documento, Vehiculo } from '../../../src/dominio/conductores/modelos.js';
import { crearRepositorioConductoresMemoria } from '../../../src/infra/memoria/conductores/repositorioConductoresMemoria.js';

const AHORA = new Date('2026-11-20T12:00:00.000Z');
const ADMIN = Object.freeze({ id: 'admin-de-prueba', rol: 'administrador' });

function crearContexto() {
  const repositorio = crearRepositorioConductoresMemoria();
  const usuarios = new Map();
  const servicioIdentidad = {
    async obtenerUsuario(usuarioId) {
      return usuarios.get(usuarioId) ?? null;
    },
    async obtenerUsuarios(usuarioIds) {
      return usuarioIds.map((usuarioId) => usuarios.get(usuarioId)).filter(Boolean);
    },
  };
  const casos = crearCasosConductores({
    repositorio,
    servicioIdentidad,
    servicioViajes: {},
    reloj: { ahora: () => AHORA },
  });
  return { casos, repositorio, usuarios };
}

function agregarUsuario(usuarios, { nombre, email, estado = 'activo' }) {
  const id = randomUUID();
  usuarios.set(id, {
    id, nombre, email, rol: 'chofer', estado, creadoEn: AHORA,
  });
  return id;
}

async function sembrarConductor(contexto, {
  nombre, email, estado = 'activo', creadoEn,
  estadoHabilitacion = 'pendiente', estadoOperativo = 'desconectado',
  telefono = '+54 11 5555-1234', licenciaVenceEn = null, vehiculos = [],
}) {
  const { repositorio, usuarios } = contexto;
  const usuarioId = agregarUsuario(usuarios, { nombre, email, estado });
  const perfil = new Conductor({
    id: randomUUID(),
    usuarioId,
    telefono,
    biografia: null,
    estadoHabilitacion,
    motivoHabilitacion: null,
    estadoOperativo,
    vehiculoActivoId: null,
    creadoEn,
    actualizadoEn: creadoEn,
  });

  for (const [indice, vehiculo] of vehiculos.entries()) {
    await repositorio.guardarVehiculo(new Vehiculo({
      id: randomUUID(),
      conductorId: perfil.id,
      tipo: 'auto',
      patente: vehiculo.patente ??
        `AA${indice}${perfil.usuarioId.replaceAll('-', '').slice(0, 6).toUpperCase()}`,
      marca: 'Toyota',
      modelo: 'Etios',
      anio: 2020,
      capacidadPasajeros: 4,
      accesible: false,
      estadoHabilitacion: vehiculo.estadoHabilitacion ?? 'pendiente',
      motivoHabilitacion: null,
      creadoEn,
      actualizadoEn: creadoEn,
    }));
  }

  if (licenciaVenceEn) {
    await repositorio.guardarDocumento(new Documento({
      id: randomUUID(),
      conductorId: perfil.id,
      vehiculoId: null,
      tipo: 'licencia',
      referencia: 'referencia-de-prueba',
      venceEn: licenciaVenceEn,
      actualizadoEn: creadoEn,
    }));
  }

  await repositorio.guardarPerfil(perfil);
  return { usuarioId, perfil };
}

test('la cola administrativa exige rol administrador y compone identidad por puerto', async () => {
  const contexto = crearContexto();
  await sembrarConductor(contexto, {
    nombre: 'Chofer Dos',
    email: 'chofer2@taxii.test',
    creadoEn: new Date('2026-02-01T10:00:00.000Z'),
    estadoHabilitacion: 'observado',
    estadoOperativo: 'disponible',
    licenciaVenceEn: '2000-01-01',
    vehiculos: [{ patente: 'BB111BB' }],
  });
  await sembrarConductor(contexto, {
    nombre: 'Chofer Uno',
    email: 'chofer1@taxii.test',
    creadoEn: new Date('2026-01-01T10:00:00.000Z'),
    estadoHabilitacion: 'pendiente',
    telefono: '+54 11 4444-3333',
    licenciaVenceEn: '2090-12-31',
    vehiculos: [
      { patente: 'AA111AA' },
      { patente: 'AA222AA', estadoHabilitacion: 'habilitado' },
    ],
  });

  await assert.rejects(
    contexto.casos.listarConductoresAdministracion({
      actor: { id: 'chofer', rol: 'chofer' },
    }),
    (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
  );

  const resultado = await contexto.casos.listarConductoresAdministracion({ actor: ADMIN });

  assert.equal(resultado.total, 2);
  assert.equal(resultado.siguienteCursor, null);
  assert.deepEqual(
    resultado.conductores.map((conductor) => conductor.email),
    ['chofer1@taxii.test', 'chofer2@taxii.test'],
  );

  const [primero, segundo] = resultado.conductores;
  assert.equal(primero.nombre, 'Chofer Uno');
  assert.equal(primero.telefono, '+54 11 4444-3333');
  assert.equal(primero.estadoUsuario, 'activo');
  assert.equal(primero.estadoHabilitacion, 'pendiente');
  assert.equal(primero.motivoHabilitacion, null);
  assert.equal(primero.estadoOperativo, 'desconectado');
  assert.equal(primero.licenciaVigente, true);
  assert.equal(primero.vehiculos, 2);
  assert.equal(primero.vehiculosPendientes, 1);
  assert.deepEqual(primero.creadoEn, new Date('2026-01-01T10:00:00.000Z'));
  assert.deepEqual(primero.actualizadoEn, new Date('2026-01-01T10:00:00.000Z'));

  assert.equal(segundo.licenciaVigente, false);
  assert.equal(segundo.vehiculos, 1);
  assert.equal(segundo.vehiculosPendientes, 1);
  assert.equal(segundo.estadoOperativo, 'disponible');

  const serializado = JSON.stringify(resultado);
  assert.equal(serializado.includes('hashContrasena'), false);
  assert.equal(serializado.includes('contrasena'), false);
});

test('filtros, paginación por desplazamiento y cursores inválidos', async () => {
  const contexto = crearContexto();
  const fechas = [
    new Date('2026-01-01T10:00:00.000Z'),
    new Date('2026-01-02T10:00:00.000Z'),
    new Date('2026-01-03T10:00:00.000Z'),
  ];
  const conductores = [];
  for (const [indice, fecha] of fechas.entries()) {
    conductores.push(await sembrarConductor(contexto, {
      nombre: `Chofer ${indice + 1}`,
      email: `chofer${indice + 1}@taxii.test`,
      creadoEn: fecha,
      estadoHabilitacion: indice === 1 ? 'observado' : 'pendiente',
      estadoOperativo: indice === 2 ? 'disponible' : 'desconectado',
    }));
  }

  const primeraPagina = await contexto.casos.listarConductoresAdministracion({
    actor: ADMIN, limite: 1,
  });
  assert.equal(primeraPagina.total, 3);
  assert.equal(primeraPagina.conductores.length, 1);
  assert.equal(primeraPagina.conductores[0].usuarioId, conductores[0].usuarioId);
  assert.equal(primeraPagina.siguienteCursor, '1');

  const segundaPagina = await contexto.casos.listarConductoresAdministracion({
    actor: ADMIN, limite: 1, cursor: primeraPagina.siguienteCursor,
  });
  assert.equal(segundaPagina.conductores[0].usuarioId, conductores[1].usuarioId);
  assert.equal(segundaPagina.siguienteCursor, '2');

  const terceraPagina = await contexto.casos.listarConductoresAdministracion({
    actor: ADMIN, limite: 1, cursor: '2',
  });
  assert.equal(terceraPagina.conductores[0].usuarioId, conductores[2].usuarioId);
  assert.equal(terceraPagina.siguienteCursor, null);

  const fueraDeRango = await contexto.casos.listarConductoresAdministracion({
    actor: ADMIN, cursor: '3',
  });
  assert.deepEqual(fueraDeRango.conductores, []);
  assert.equal(fueraDeRango.siguienteCursor, null);
  assert.equal(fueraDeRango.total, 3);

  const observados = await contexto.casos.listarConductoresAdministracion({
    actor: ADMIN, estadoHabilitacion: 'observado',
  });
  assert.equal(observados.total, 1);
  assert.equal(observados.conductores[0].usuarioId, conductores[1].usuarioId);

  const disponibles = await contexto.casos.listarConductoresAdministracion({
    actor: ADMIN, estadoOperativo: 'disponible',
  });
  assert.equal(disponibles.total, 1);
  assert.equal(disponibles.conductores[0].usuarioId, conductores[2].usuarioId);

  const combinados = await contexto.casos.listarConductoresAdministracion({
    actor: ADMIN, estadoHabilitacion: 'observado', estadoOperativo: 'disponible',
  });
  assert.equal(combinados.total, 0);

  for (const cursor of ['abc', '-1', '', '1.5', '99999999999999999999']) {
    await assert.rejects(
      contexto.casos.listarConductoresAdministracion({ actor: ADMIN, cursor }),
      (error) => error.codigo === 'CURSOR_INVALIDO' && error.estadoHttp === 400,
    );
  }

  for (const limite of [0, -1, 101]) {
    await assert.rejects(
      contexto.casos.listarConductoresAdministracion({ actor: ADMIN, limite }),
      (error) => error.codigo === 'LIMITE_INVALIDO' && error.estadoHttp === 400,
    );
  }
});
