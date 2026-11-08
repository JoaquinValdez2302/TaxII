import test from 'node:test';
import assert from 'node:assert/strict';
import { crearAppDePrueba, peticion } from '../ayudas/app.js';
import {
  sembrarUsuariosEnRepositorio, USUARIOS_DE_PRUEBA,
} from '../../src/infra/semilla/usuariosDePrueba.js';
import { crearRepositorioUsuariosMemoria } from '../../src/infra/memoria/identidad/repositorioUsuariosMemoria.js';

/**
 * El sistema debe poder arrancar y demostrarse en una máquina sin Docker ni PostgreSQL.
 * Eso exige que la siembra de usuarios no dependa del adaptador SQL, porque sin usuarios
 * sembrados no hay forma de autenticarse como administrador u operador: el registro público
 * sólo admite los roles `pasajero` y `chofer`.
 */

test('con SEMILLA_AL_ARRANCAR el sistema arranca usable sin PostgreSQL', async (t) => {
  const app = await crearAppDePrueba({
    PERSISTENCIA: 'memoria',
    SEMILLA_AL_ARRANCAR: 'true',
  });
  t.after(() => app.cerrar());

  // Sin pool, /ready debe informar que el sistema está listo.
  const listo = await peticion(app.baseUrl, '/ready');
  assert.equal(listo.estado, 200);
  assert.equal(listo.cuerpo.estado, 'listo');

  // El administrador sembrado puede autenticarse con las credenciales documentadas.
  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: 'admin@taxii.test', contrasena: 'Admin123!' },
  });
  assert.equal(login.estado, 200, JSON.stringify(login.cuerpo));
  assert.equal(login.cuerpo.usuario.rol, 'administrador');
  assert.ok(login.cuerpo.tokens.acceso);

  // El operador también, que es el otro rol no autorregistrable.
  const operador = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: 'operator@taxii.test', contrasena: 'Operator123!' },
  });
  assert.equal(operador.estado, 200);
  assert.equal(operador.cuerpo.usuario.rol, 'operador');

  // Y esos tokens sirven de verdad para una operación reservada a la operación.
  const ruta = `/despacho/clientes/${login.cuerpo.usuario.id}/solicitudes`;
  for (const token of [login.cuerpo.tokens.acceso, operador.cuerpo.tokens.acceso]) {
    const respuesta = await peticion(app.baseUrl, ruta, { token });
    assert.equal(respuesta.estado, 200, JSON.stringify(respuesta.cuerpo));
    assert.deepEqual(respuesta.cuerpo.solicitudes, []);
  }

  // Contraste: un pasajero sembrado no puede usar la misma ruta.
  const pasajero = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: 'passenger1@taxii.test', contrasena: 'Passenger123!' },
  });
  assert.equal(pasajero.estado, 200);
  const denegado = await peticion(app.baseUrl, ruta, { token: pasajero.cuerpo.tokens.acceso });
  assert.equal(denegado.estado, 403);
});

test('sin SEMILLA_AL_ARRANCAR no se crea ningún usuario', async (t) => {
  const app = await crearAppDePrueba({ PERSISTENCIA: 'memoria' });
  t.after(() => app.cerrar());

  const login = await peticion(app.baseUrl, '/auth/login', {
    method: 'POST', body: { email: 'admin@taxii.test', contrasena: 'Admin123!' },
  });
  assert.equal(login.estado, 401, 'la siembra no debe ocurrir por defecto');
});

test('la siembra por puerto es idempotente y cubre los cuatro roles', async () => {
  const repositorioUsuarios = crearRepositorioUsuariosMemoria();
  const hasher = { async hashear(contrasena) { return `hash:${contrasena}`; } };
  const reloj = { ahora: () => new Date('2026-11-08T18:00:00.000Z') };

  const primera = await sembrarUsuariosEnRepositorio({ repositorioUsuarios, hasher, reloj });
  assert.equal(primera.sembrados, USUARIOS_DE_PRUEBA.length);
  assert.equal(primera.existentes, 0);

  // Llamarla dos veces no debe fallar por email duplicado ni crear copias.
  const segunda = await sembrarUsuariosEnRepositorio({ repositorioUsuarios, hasher, reloj });
  assert.equal(segunda.sembrados, 0);
  assert.equal(segunda.existentes, USUARIOS_DE_PRUEBA.length);

  for (const rol of ['administrador', 'operador', 'pasajero', 'chofer']) {
    assert.ok(
      USUARIOS_DE_PRUEBA.some((usuario) => usuario.rol === rol),
      `la semilla debe incluir un usuario con rol ${rol}`,
    );
  }
});

test('la semilla al arrancar está prohibida en producción', async () => {
  const { validarEntorno } = await import('../../src/config/entorno.js');

  assert.throws(
    () => validarEntorno({
      NODE_ENV: 'production',
      PERSISTENCIA: 'memoria',
      SEMILLA_AL_ARRANCAR: 'true',
      JWT_SECRET: 'un-secreto-de-produccion-con-mas-de-32-caracteres',
    }),
    /SEMILLA_AL_ARRANCAR/,
  );

  // En desarrollo, en cambio, memoria sin DATABASE_URL es una configuración válida.
  const entorno = validarEntorno({
    NODE_ENV: 'development',
    PERSISTENCIA: 'memoria',
    SEMILLA_AL_ARRANCAR: 'true',
    JWT_SECRET: 'secreto-de-desarrollo-con-mas-de-32-caracteres-00',
  });
  assert.equal(entorno.PERSISTENCIA, 'memoria');
  assert.equal(entorno.SEMILLA_AL_ARRANCAR, true);
  assert.equal(entorno.DATABASE_URL, undefined);
});
