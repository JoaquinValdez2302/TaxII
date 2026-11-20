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

  const creados = [];

  for (const [indice, vehiculo] of vehiculos.entries()) {
    creados.push(await repositorio.guardarVehiculo(new Vehiculo({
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
      creadoEn: vehiculo.creadoEn ?? creadoEn,
      actualizadoEn: vehiculo.actualizadoEn ?? vehiculo.creadoEn ?? creadoEn,
    })));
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
  return { usuarioId, perfil, vehiculos: creados };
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

test('la cola administrativa de vehículos compone nombre, vigencia documental y pagina', async () => {
  const contexto = crearContexto();
  const choferUno = await sembrarConductor(contexto, {
    nombre: 'Chofer Uno',
    email: 'chofer1@taxii.test',
    creadoEn: new Date('2026-01-01T10:00:00.000Z'),
    licenciaVenceEn: '2090-12-31',
    vehiculos: [
      {
        patente: 'AA111AA',
        estadoHabilitacion: 'observado',
        creadoEn: new Date('2026-01-01T11:00:00.000Z'),
      },
      {
        patente: 'AA222AA',
        estadoHabilitacion: 'pendiente',
        creadoEn: new Date('2026-01-02T11:00:00.000Z'),
      },
    ],
  });
  const choferDos = await sembrarConductor(contexto, {
    nombre: 'Chofer Dos',
    email: 'chofer2@taxii.test',
    creadoEn: new Date('2026-02-01T10:00:00.000Z'),
    licenciaVenceEn: '2000-01-01',
    vehiculos: [{
      patente: 'BB111BB',
      estadoHabilitacion: 'pendiente',
      creadoEn: new Date('2026-02-01T11:00:00.000Z'),
    }],
  });
  const [vehiculoUno, vehiculoDos] = choferUno.vehiculos;
  const [vehiculoTres] = choferDos.vehiculos;

  const documentos = [
    [vehiculoUno, 'seguro', '2090-12-31'],
    [vehiculoUno, 'cedula', '2090-12-31'],
    [vehiculoDos, 'seguro', '2090-12-31'],
    [vehiculoDos, 'cedula', '2000-01-01'],
    [vehiculoTres, 'seguro', '2090-12-31'],
    [vehiculoTres, 'cedula', '2090-12-31'],
  ];
  for (const [vehiculo, tipo, venceEn] of documentos) {
    await contexto.repositorio.guardarDocumento(new Documento({
      id: randomUUID(),
      conductorId: vehiculo.conductorId,
      vehiculoId: vehiculo.id,
      tipo,
      referencia: `referencia-${tipo}`,
      venceEn,
      actualizadoEn: vehiculo.creadoEn,
    }));
  }
  await contexto.repositorio.guardarVehiculo(new Vehiculo({
    ...vehiculoUno, estadoHabilitacion: 'observado',
    motivoHabilitacion: 'Revisar cédula del conductor',
  }));
  await contexto.repositorio.guardarVehiculo(new Vehiculo({
    ...vehiculoDos, estadoHabilitacion: 'pendiente', motivoHabilitacion: null,
  }));
  await contexto.repositorio.guardarVehiculo(new Vehiculo({
    ...vehiculoTres, estadoHabilitacion: 'pendiente', motivoHabilitacion: null,
  }));

  await assert.rejects(
    contexto.casos.listarVehiculosAdministracion({
      actor: { id: 'operador', rol: 'operador' },
    }),
    (error) => error.codigo === 'ROL_INSUFICIENTE' && error.estadoHttp === 403,
  );

  const resultado = await contexto.casos.listarVehiculosAdministracion({ actor: ADMIN });
  assert.equal(resultado.total, 3);
  assert.equal(resultado.siguienteCursor, null);
  assert.deepEqual(
    resultado.vehiculos.map((vehiculo) => vehiculo.patente),
    ['AA111AA', 'AA222AA', 'BB111BB'],
  );

  const [primero, segundo, tercero] = resultado.vehiculos;
  assert.deepEqual(Object.keys(primero).sort(), [
    'accesible', 'actualizadoEn', 'anio', 'capacidadPasajeros', 'cedulaVigente',
    'conductorNombre', 'conductorUsuarioId', 'creadoEn', 'documentacionCompleta',
    'estadoHabilitacion', 'id', 'licenciaVigente', 'marca', 'modelo',
    'motivoHabilitacion', 'patente', 'seguroVigente', 'tipo',
  ]);
  assert.equal(primero.id, vehiculoUno.id);
  assert.equal(primero.conductorUsuarioId, choferUno.usuarioId);
  assert.equal(primero.conductorNombre, 'Chofer Uno');
  assert.equal(primero.tipo, 'auto');
  assert.equal(primero.patente, 'AA111AA');
  assert.equal(primero.marca, 'Toyota');
  assert.equal(primero.modelo, 'Etios');
  assert.equal(primero.anio, 2020);
  assert.equal(primero.capacidadPasajeros, 4);
  assert.equal(primero.accesible, false);
  assert.equal(primero.estadoHabilitacion, 'observado');
  assert.equal(primero.motivoHabilitacion, 'Revisar cédula del conductor');
  assert.equal(primero.licenciaVigente, true);
  assert.equal(primero.seguroVigente, true);
  assert.equal(primero.cedulaVigente, true);
  assert.equal(primero.documentacionCompleta, true);
  assert.deepEqual(primero.creadoEn, new Date('2026-01-01T11:00:00.000Z'));

  assert.equal(segundo.cedulaVigente, false);
  assert.equal(segundo.documentacionCompleta, false);
  assert.equal(tercero.licenciaVigente, false);
  assert.equal(tercero.conductorNombre, 'Chofer Dos');
  assert.equal(tercero.documentacionCompleta, false);

  const observados = await contexto.casos.listarVehiculosAdministracion({
    actor: ADMIN, estadoHabilitacion: 'observado',
  });
  assert.equal(observados.total, 1);
  assert.equal(observados.vehiculos[0].patente, 'AA111AA');

  const delChoferUno = await contexto.casos.listarVehiculosAdministracion({
    actor: ADMIN, conductorUsuarioId: choferUno.usuarioId,
  });
  assert.equal(delChoferUno.total, 2);
  assert.deepEqual(
    delChoferUno.vehiculos.map((vehiculo) => vehiculo.patente),
    ['AA111AA', 'AA222AA'],
  );

  const combinados = await contexto.casos.listarVehiculosAdministracion({
    actor: ADMIN, estadoHabilitacion: 'pendiente',
    conductorUsuarioId: choferUno.usuarioId,
  });
  assert.equal(combinados.total, 1);
  assert.equal(combinados.vehiculos[0].patente, 'AA222AA');

  const inexistente = await contexto.casos.listarVehiculosAdministracion({
    actor: ADMIN, conductorUsuarioId: randomUUID(),
  });
  assert.equal(inexistente.total, 0);
  assert.deepEqual(inexistente.vehiculos, []);

  const primeraPagina = await contexto.casos.listarVehiculosAdministracion({
    actor: ADMIN, limite: 1,
  });
  assert.equal(primeraPagina.vehiculos.length, 1);
  assert.equal(primeraPagina.vehiculos[0].patente, 'AA111AA');
  assert.equal(primeraPagina.siguienteCursor, '1');
  assert.equal(primeraPagina.total, 3);

  const segundaPagina = await contexto.casos.listarVehiculosAdministracion({
    actor: ADMIN, limite: 1, cursor: primeraPagina.siguienteCursor,
  });
  assert.equal(segundaPagina.vehiculos[0].patente, 'AA222AA');
  assert.equal(segundaPagina.siguienteCursor, '2');

  const terceraPagina = await contexto.casos.listarVehiculosAdministracion({
    actor: ADMIN, limite: 1, cursor: '2',
  });
  assert.equal(terceraPagina.vehiculos[0].patente, 'BB111BB');
  assert.equal(terceraPagina.siguienteCursor, null);

  const fueraDeRango = await contexto.casos.listarVehiculosAdministracion({
    actor: ADMIN, cursor: '3',
  });
  assert.deepEqual(fueraDeRango.vehiculos, []);
  assert.equal(fueraDeRango.siguienteCursor, null);
  assert.equal(fueraDeRango.total, 3);

  for (const cursor of ['abc', '-1', '', '1.5', '99999999999999999999']) {
    await assert.rejects(
      contexto.casos.listarVehiculosAdministracion({ actor: ADMIN, cursor }),
      (error) => error.codigo === 'CURSOR_INVALIDO' && error.estadoHttp === 400,
    );
  }

  for (const limite of [0, -1, 101]) {
    await assert.rejects(
      contexto.casos.listarVehiculosAdministracion({ actor: ADMIN, limite }),
      (error) => error.codigo === 'LIMITE_INVALIDO' && error.estadoHttp === 400,
    );
  }

  const serializado = JSON.stringify(resultado);
  for (const prohibido of ['referencia', 'documentos', 'conductorId', 'hashContrasena']) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }
});
