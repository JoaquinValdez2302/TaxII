import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  crearAppDePrueba, crearUsuarioDirecto, peticion,
} from '../ayudas/app.js';
import { Vehiculo } from '../../src/dominio/conductores/modelos.js';

const CAMPOS_VEHICULO_ADMIN = [
  'accesible', 'actualizadoEn', 'anio', 'capacidadPasajeros', 'cedulaVigente',
  'conductorNombre', 'conductorUsuarioId', 'creadoEn', 'documentacionCompleta',
  'estadoHabilitacion', 'id', 'licenciaVigente', 'marca', 'modelo',
  'motivoHabilitacion', 'patente', 'seguroVigente', 'tipo',
];

async function iniciarSesion(app, {
  email = `${randomUUID()}@taxii.test`, nombre = 'Persona de prueba',
  rol = 'pasajero', estado = 'activo',
} = {}) {
  const usuario = await crearUsuarioDirecto(app.repositorios, app.hasher, {
    email, nombre, rol,
  });
  if (estado !== 'activo') {
    await app.repositorios.usuarios.actualizarEstado(usuario.id, estado, new Date());
  }
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email, contrasena: 'Password123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  return { usuario, token: login.cuerpo.tokens.acceso };
}

async function crearPerfil(app, sesion, telefono = '+54 11 5555-1234') {
  const respuesta = await peticion(app.baseUrl, '/conductores/me', {
    method: 'PUT', token: sesion.token, body: { telefono },
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.perfil;
}

async function crearVehiculo(app, sesion, patente) {
  const respuesta = await peticion(app.baseUrl, '/conductores/me/vehiculos', {
    method: 'POST',
    token: sesion.token,
    body: {
      tipo: 'auto', patente, marca: 'Toyota', modelo: 'Corolla',
      anio: 2022, capacidadPasajeros: 4, accesible: false,
    },
  });
  assert.equal(respuesta.estado, 201, JSON.stringify(respuesta.cuerpo));
  return respuesta.cuerpo.vehiculo;
}

async function fijarVehiculo(app, vehiculoId, cambios) {
  const vehiculo = await app.repositorios.conductores.buscarVehiculo(vehiculoId);
  await app.repositorios.conductores.guardarVehiculo(new Vehiculo({ ...vehiculo, ...cambios }));
}

async function guardarDocumento(app, sesion, vehiculoId, tipo, venceEn) {
  const ruta = tipo === 'licencia'
    ? '/conductores/me/documentos/licencia'
    : `/conductores/me/vehiculos/${vehiculoId}/documentos/${tipo}`;
  const respuesta = await peticion(app.baseUrl, ruta, {
    method: 'PUT',
    token: sesion.token,
    body: { referencia: `referencia-${tipo}-${randomUUID()}`, venceEn },
  });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
}

async function prepararCola(app) {
  const admin = await iniciarSesion(app, {
    email: 'admin-vehiculos@taxii.test', nombre: 'Administradora', rol: 'administrador',
  });
  const chofer1 = await iniciarSesion(app, {
    email: 'chofer-vehiculos-uno@taxii.test', nombre: 'Chofer Uno', rol: 'chofer',
  });
  const chofer2 = await iniciarSesion(app, {
    email: 'chofer-vehiculos-dos@taxii.test', nombre: 'Chofer Dos', rol: 'chofer',
  });

  await crearPerfil(app, chofer1, '+54 11 4444-3333');
  await crearPerfil(app, chofer2, '+54 11 5555-4444');

  const vehiculo1 = await crearVehiculo(app, chofer1, 'AA111AA');
  const vehiculo2 = await crearVehiculo(app, chofer1, 'AA222AA');
  const vehiculo3 = await crearVehiculo(app, chofer2, 'BB111BB');

  await guardarDocumento(app, chofer1, null, 'licencia', '2090-12-31');
  await guardarDocumento(app, chofer1, vehiculo1.id, 'seguro', '2090-12-31');
  await guardarDocumento(app, chofer1, vehiculo1.id, 'cedula', '2090-12-31');
  await guardarDocumento(app, chofer1, vehiculo2.id, 'seguro', '2090-12-31');
  await guardarDocumento(app, chofer1, vehiculo2.id, 'cedula', '2000-01-01');
  await guardarDocumento(app, chofer2, null, 'licencia', '2000-01-01');
  await guardarDocumento(app, chofer2, vehiculo3.id, 'seguro', '2090-12-31');
  await guardarDocumento(app, chofer2, vehiculo3.id, 'cedula', '2090-12-31');

  // Fechas y estados posteriores a los documentos: guardar un documento reabre la revisión.
  await fijarVehiculo(app, vehiculo1.id, {
    estadoHabilitacion: 'observado',
    motivoHabilitacion: 'Revisar cédula del conductor',
    creadoEn: new Date('2026-03-01T10:00:00.000Z'),
    actualizadoEn: new Date('2026-03-01T10:00:00.000Z'),
  });
  await fijarVehiculo(app, vehiculo2.id, {
    estadoHabilitacion: 'pendiente', motivoHabilitacion: null,
    creadoEn: new Date('2026-01-01T10:00:00.000Z'),
    actualizadoEn: new Date('2026-01-01T10:00:00.000Z'),
  });
  await fijarVehiculo(app, vehiculo3.id, {
    estadoHabilitacion: 'pendiente', motivoHabilitacion: null,
    creadoEn: new Date('2026-02-01T10:00:00.000Z'),
    actualizadoEn: new Date('2026-02-01T10:00:00.000Z'),
  });

  return {
    admin, chofer1, chofer2, vehiculo1, vehiculo2, vehiculo3,
  };
}

test('GET /admin/vehiculos lista la cola con nombre, vigencia y paginación', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());
  const {
    admin, chofer1, chofer2, vehiculo1, vehiculo2, vehiculo3,
  } = await prepararCola(app);

  const respuesta = await peticion(app.baseUrl, '/admin/vehiculos', { token: admin.token });
  assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
  assert.equal(respuesta.cuerpo.total, 3);
  assert.equal(respuesta.cuerpo.siguienteCursor, null);
  assert.deepEqual(
    respuesta.cuerpo.vehiculos.map((vehiculo) => vehiculo.patente),
    ['AA222AA', 'BB111BB', 'AA111AA'],
  );

  const [primero, segundo, tercero] = respuesta.cuerpo.vehiculos;
  assert.deepEqual(Object.keys(primero).sort(), CAMPOS_VEHICULO_ADMIN);
  assert.equal(primero.id, vehiculo2.id);
  assert.equal(primero.conductorUsuarioId, chofer1.usuario.id);
  assert.equal(primero.conductorNombre, 'Chofer Uno');
  assert.equal(primero.tipo, 'auto');
  assert.equal(primero.patente, 'AA222AA');
  assert.equal(primero.marca, 'Toyota');
  assert.equal(primero.modelo, 'Corolla');
  assert.equal(primero.anio, 2022);
  assert.equal(primero.capacidadPasajeros, 4);
  assert.equal(primero.accesible, false);
  assert.equal(primero.estadoHabilitacion, 'pendiente');
  assert.equal(primero.motivoHabilitacion, null);
  assert.equal(primero.licenciaVigente, true);
  assert.equal(primero.seguroVigente, true);
  assert.equal(primero.cedulaVigente, false);
  assert.equal(primero.documentacionCompleta, false);
  assert.equal(primero.creadoEn, '2026-01-01T10:00:00.000Z');
  assert.equal(primero.actualizadoEn, '2026-01-01T10:00:00.000Z');

  assert.equal(segundo.id, vehiculo3.id);
  assert.equal(segundo.conductorUsuarioId, chofer2.usuario.id);
  assert.equal(segundo.conductorNombre, 'Chofer Dos');
  assert.equal(segundo.licenciaVigente, false);
  assert.equal(segundo.seguroVigente, true);
  assert.equal(segundo.cedulaVigente, true);
  assert.equal(segundo.documentacionCompleta, false);

  assert.equal(tercero.id, vehiculo1.id);
  assert.equal(tercero.conductorNombre, 'Chofer Uno');
  assert.equal(tercero.estadoHabilitacion, 'observado');
  assert.equal(tercero.motivoHabilitacion, 'Revisar cédula del conductor');
  assert.equal(tercero.licenciaVigente, true);
  assert.equal(tercero.seguroVigente, true);
  assert.equal(tercero.cedulaVigente, true);
  assert.equal(tercero.documentacionCompleta, true);

  const serializado = JSON.stringify(respuesta.cuerpo);
  for (const prohibido of [
    'hashContrasena', 'contrasena', 'token', 'referencia', 'documentos',
    'conductorId', 'email', 'telefono', 'latitud', 'longitud',
  ]) {
    assert.equal(serializado.includes(prohibido), false, `no debe incluir ${prohibido}`);
  }

  const primeraPagina = await peticion(app.baseUrl, '/admin/vehiculos?limite=2', {
    token: admin.token,
  });
  assert.equal(primeraPagina.estado, 200);
  assert.equal(primeraPagina.cuerpo.vehiculos.length, 2);
  assert.equal(primeraPagina.cuerpo.total, 3);
  assert.equal(primeraPagina.cuerpo.siguienteCursor, '2');

  const segundaPagina = await peticion(app.baseUrl,
    `/admin/vehiculos?limite=2&cursor=${primeraPagina.cuerpo.siguienteCursor}`, {
      token: admin.token,
    });
  assert.equal(segundaPagina.estado, 200);
  assert.equal(segundaPagina.cuerpo.vehiculos.length, 1);
  assert.equal(segundaPagina.cuerpo.vehiculos[0].id, vehiculo1.id);
  assert.equal(segundaPagina.cuerpo.total, 3);
  assert.equal(segundaPagina.cuerpo.siguienteCursor, null);

  const observados = await peticion(app.baseUrl,
    '/admin/vehiculos?estadoHabilitacion=observado', { token: admin.token });
  assert.equal(observados.estado, 200);
  assert.equal(observados.cuerpo.total, 1);
  assert.equal(observados.cuerpo.vehiculos[0].id, vehiculo1.id);

  const delChoferUno = await peticion(app.baseUrl,
    `/admin/vehiculos?conductorUsuarioId=${chofer1.usuario.id}`, { token: admin.token });
  assert.equal(delChoferUno.estado, 200);
  assert.equal(delChoferUno.cuerpo.total, 2);
  assert.deepEqual(
    delChoferUno.cuerpo.vehiculos.map((vehiculo) => vehiculo.patente),
    ['AA222AA', 'AA111AA'],
  );

  const combinados = await peticion(app.baseUrl,
    `/admin/vehiculos?conductorUsuarioId=${chofer1.usuario.id}&estadoHabilitacion=pendiente`, {
      token: admin.token,
    });
  assert.equal(combinados.estado, 200);
  assert.equal(combinados.cuerpo.total, 1);
  assert.equal(combinados.cuerpo.vehiculos[0].id, vehiculo2.id);

  const inexistente = await peticion(app.baseUrl,
    `/admin/vehiculos?conductorUsuarioId=${randomUUID()}`, { token: admin.token });
  assert.equal(inexistente.estado, 200);
  assert.equal(inexistente.cuerpo.total, 0);
  assert.deepEqual(inexistente.cuerpo.vehiculos, []);
  assert.equal(inexistente.cuerpo.siguienteCursor, null);
});

test('GET /admin/vehiculos exige administrador y valida la query', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const admin = await iniciarSesion(app, {
    email: 'admin-vehiculos-validacion@taxii.test', rol: 'administrador',
  });
  const operador = await iniciarSesion(app, {
    email: 'operador-vehiculos-validacion@taxii.test', rol: 'operador',
  });
  const chofer = await iniciarSesion(app, {
    email: 'chofer-vehiculos-validacion@taxii.test', rol: 'chofer',
  });
  const pasajero = await iniciarSesion(app, {
    email: 'pasajero-vehiculos-validacion@taxii.test', rol: 'pasajero',
  });

  const sinToken = await peticion(app.baseUrl, '/admin/vehiculos');
  assert.equal(sinToken.estado, 401);

  for (const sesion of [operador, chofer, pasajero]) {
    const denegado = await peticion(app.baseUrl, '/admin/vehiculos', {
      token: sesion.token,
    });
    assert.equal(denegado.estado, 403);
    assert.equal(denegado.cuerpo.error.codigo, 'ROL_INSUFICIENTE');
  }

  for (const cursor of ['abc', '-1', '', '1.5', '999999999999999999999']) {
    const respuesta = await peticion(app.baseUrl,
      `/admin/vehiculos?cursor=${encodeURIComponent(cursor)}`, {
        token: admin.token,
      });
    assert.equal(respuesta.estado, 400, `cursor ${JSON.stringify(cursor)}`);
    assert.equal(respuesta.cuerpo.error.codigo, 'CURSOR_INVALIDO');
  }

  for (const limite of ['0', '101', '-1']) {
    const respuesta = await peticion(app.baseUrl, `/admin/vehiculos?limite=${limite}`, {
      token: admin.token,
    });
    assert.equal(respuesta.estado, 400);
    assert.equal(respuesta.cuerpo.error.codigo, 'LIMITE_INVALIDO');
  }

  const limiteNoNumerico = await peticion(app.baseUrl, '/admin/vehiculos?limite=abc', {
    token: admin.token,
  });
  assert.equal(limiteNoNumerico.estado, 400);
  assert.equal(limiteNoNumerico.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const filtroInvalido = await peticion(app.baseUrl,
    '/admin/vehiculos?estadoHabilitacion=inexistente', { token: admin.token });
  assert.equal(filtroInvalido.estado, 400);
  assert.equal(filtroInvalido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const conductorInvalido = await peticion(app.baseUrl,
    '/admin/vehiculos?conductorUsuarioId=no-es-un-uuid', { token: admin.token });
  assert.equal(conductorInvalido.estado, 400);
  assert.equal(conductorInvalido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const campoDesconocido = await peticion(app.baseUrl, '/admin/vehiculos?orden=desc', {
    token: admin.token,
  });
  assert.equal(campoDesconocido.estado, 400);
  assert.equal(campoDesconocido.cuerpo.error.codigo, 'DATOS_INVALIDOS');

  const valido = await peticion(app.baseUrl,
    '/admin/vehiculos?estadoHabilitacion=pendiente&conductorUsuarioId=00000000-0000-4000-8000-000000000000&limite=20&cursor=0', {
      token: admin.token,
    });
  assert.equal(valido.estado, 200);
  assert.deepEqual(valido.cuerpo, { vehiculos: [], siguienteCursor: null, total: 0 });
});
