import test from 'node:test';
import assert from 'node:assert/strict';
import { crearRegistrarUsuario } from '../../../src/dominio/identidad/casos-uso/registrarUsuario.js';
import { crearAutenticar } from '../../../src/dominio/identidad/casos-uso/autenticar.js';
import {
  crearCerrarSesion,
  crearRenovarSesion,
} from '../../../src/dominio/identidad/casos-uso/sesiones.js';
import { crearRepositorioUsuariosMemoria } from '../../../src/infra/memoria/identidad/repositorioUsuariosMemoria.js';
import { crearRepositorioSesionesMemoria } from '../../../src/infra/memoria/identidad/repositorioSesionesMemoria.js';

const hasher = {
  async hashear(contrasena) {
    return `hash:${contrasena}`;
  },
  async verificar(contrasena, hash) {
    return hash === `hash:${contrasena}`;
  },
};

const reloj = { ahora: () => new Date('2026-01-01T00:00:00.000Z') };

function crearServicioTokensFake() {
  let numero = 0;
  return {
    async firmarAcceso({ usuarioId, sesionId }) {
      return `acceso:${usuarioId}:${sesionId}`;
    },
    async verificarAcceso(token) {
      const [, usuarioId, sesionId] = token.split(':');
      return { usuarioId, rol: 'pasajero', sesionId };
    },
    generarTokenOpaco() {
      numero += 1;
      return `refresco-${numero}`;
    },
    hashToken(token) {
      return `hash-${token}`;
    },
  };
}

function crearEntorno() {
  const repositorioUsuarios = crearRepositorioUsuariosMemoria();
  const repositorioSesiones = crearRepositorioSesionesMemoria();
  const servicioTokens = crearServicioTokensFake();

  return {
    repositorioUsuarios,
    repositorioSesiones,
    servicioTokens,
    registrar: crearRegistrarUsuario({ repositorioUsuarios, hasher, reloj }),
    autenticar: crearAutenticar({
      repositorioUsuarios,
      repositorioSesiones,
      hasher,
      servicioTokens,
      reloj,
      ttlAccesoMs: 900_000,
      ttlRefrescoMs: 2_592_000_000,
    }),
    renovar: crearRenovarSesion({
      repositorioUsuarios,
      repositorioSesiones,
      servicioTokens,
      reloj,
      ttlAccesoMs: 900_000,
      ttlRefrescoMs: 2_592_000_000,
    }),
    cerrar: crearCerrarSesion({ repositorioSesiones, reloj }),
  };
}

const datosRegistro = {
  email: '  Persona@Ejemplo.com ',
  nombre: 'Persona',
  contrasena: 'Segura123',
  rol: 'pasajero',
};

test('registra un usuario normalizando el email y sin devolver el hash', async () => {
  const { registrar } = crearEntorno();
  const publico = await registrar(datosRegistro);

  assert.equal(publico.email, 'persona@ejemplo.com');
  assert.equal(publico.rol, 'pasajero');
  assert.equal(publico.estado, 'activo');
  assert.equal(publico.hashContrasena, undefined);
});

test('rechaza emails duplicados y roles no públicos', async () => {
  const { registrar } = crearEntorno();
  await registrar(datosRegistro);

  await assert.rejects(registrar(datosRegistro), { codigo: 'EMAIL_YA_REGISTRADO' });
  await assert.rejects(registrar({ ...datosRegistro, email: 'otro@ejemplo.com', rol: 'administrador' }), {
    codigo: 'ROL_NO_PERMITIDO',
  });
});

test('autentica con credenciales válidas y rechaza las inválidas', async () => {
  const { registrar, autenticar } = crearEntorno();
  await registrar(datosRegistro);

  const resultado = await autenticar({
    email: 'PERSONA@ejemplo.com',
    contrasena: 'Segura123',
  });

  assert.ok(resultado.tokens.acceso);
  assert.ok(resultado.tokens.refresco);
  assert.equal(resultado.usuario.email, 'persona@ejemplo.com');

  await assert.rejects(
    autenticar({ email: 'persona@ejemplo.com', contrasena: 'Incorrecta123' }),
    { codigo: 'CREDENCIALES_INVALIDAS' },
  );
  await assert.rejects(
    autenticar({ email: 'nadie@ejemplo.com', contrasena: 'Segura123' }),
    { codigo: 'CREDENCIALES_INVALIDAS' },
  );
});

test('rota el token de refresco y el anterior deja de servir', async () => {
  const { registrar, autenticar, renovar } = crearEntorno();
  await registrar(datosRegistro);
  const sesion = await autenticar({ email: datosRegistro.email, contrasena: 'Segura123' });

  const renovada = await renovar({ refresco: sesion.tokens.refresco });
  assert.notEqual(renovada.tokens.refresco, sesion.tokens.refresco);

  await assert.rejects(renovar({ refresco: sesion.tokens.refresco }), {
    codigo: 'REFRESCO_INVALIDO',
  });

  const otra = await renovar({ refresco: renovada.tokens.refresco });
  assert.ok(otra.tokens.acceso);
});

test('cerrar sesión revoca el refresco', async () => {
  const { registrar, autenticar, renovar, cerrar } = crearEntorno();
  await registrar(datosRegistro);
  const sesion = await autenticar({ email: datosRegistro.email, contrasena: 'Segura123' });

  const [, , sesionId] = sesion.tokens.acceso.split(':');
  await cerrar({ sesionId });

  await assert.rejects(renovar({ refresco: sesion.tokens.refresco }), {
    codigo: 'REFRESCO_INVALIDO',
  });
});
