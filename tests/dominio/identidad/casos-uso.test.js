import test from 'node:test';
import assert from 'node:assert/strict';
import { crearRegistrarUsuario } from '../../../src/dominio/identidad/casos-uso/registrarUsuario.js';
import { crearAltaDeUsuario } from '../../../src/dominio/identidad/casos-uso/usuarios.js';
import { ROLES_VALIDOS } from '../../../src/dominio/identidad/Usuario.js';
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

/**
 * Alta administrativa de cuentas. La autorización se comprueba en el dominio, no sólo en el
 * middleware, porque el caso de uso se puede invocar fuera de HTTP: éstos son los tests que
 * lo ejercitan por esa vía.
 */
function entornoDeAlta() {
  const repositorioUsuarios = crearRepositorioUsuariosMemoria();
  const altaDeUsuario = crearAltaDeUsuario({ repositorioUsuarios, hasher, reloj });
  return { repositorioUsuarios, altaDeUsuario };
}

const ADMIN = Object.freeze({ id: 'admin-1', rol: 'administrador' });

test('el alta administrativa crea cuentas de los cuatro roles', async () => {
  const { repositorioUsuarios, altaDeUsuario } = entornoDeAlta();

  for (const rol of ROLES_VALIDOS) {
    const creado = await altaDeUsuario({
      actor: ADMIN,
      email: `${rol}@taxii.test`,
      nombre: `Persona ${rol}`,
      contrasena: 'Password123!',
      rol,
    });

    assert.equal(creado.rol, rol);
    assert.equal(creado.estado, 'activo');
    assert.equal(creado.hashContrasena, undefined, 'la vista pública no expone el hash');

    const guardado = await repositorioUsuarios.buscarPorEmailNormalizado(`${rol}@taxii.test`);
    assert.equal(guardado.rol, rol);
    assert.notEqual(guardado.hashContrasena, 'Password123!', 'la contraseña se guarda hasheada');
  }
});

test('el alta administrativa exige administrador aunque se invoque fuera de HTTP', async () => {
  const { repositorioUsuarios, altaDeUsuario } = entornoDeAlta();

  for (const rol of ['pasajero', 'chofer', 'operador']) {
    await assert.rejects(
      () => altaDeUsuario({
        actor: { id: `actor-${rol}`, rol },
        email: `escalada-${rol}@taxii.test`,
        nombre: 'Intento de escalada',
        contrasena: 'Password123!',
        rol: 'administrador',
      }),
      (error) => {
        assert.equal(error.codigo, 'SOLO_ADMINISTRADOR');
        assert.equal(error.estadoHttp, 403);
        return true;
      },
      `el rol ${rol} no debería poder crear cuentas`,
    );

    assert.equal(
      await repositorioUsuarios.buscarPorEmailNormalizado(`escalada-${rol}@taxii.test`),
      null,
      'un alta rechazada no deja la cuenta creada',
    );
  }
});

test('el alta administrativa valida el rol, el email repetido y la forma de los datos', async () => {
  const { altaDeUsuario } = entornoDeAlta();
  const base = {
    actor: ADMIN,
    email: 'repetido@taxii.test',
    nombre: 'Persona de prueba',
    contrasena: 'Password123!',
    rol: 'operador',
  };

  await assert.rejects(
    () => altaDeUsuario({ ...base, rol: 'superadministrador' }),
    (error) => {
      assert.equal(error.codigo, 'DATOS_INVALIDOS');
      return true;
    },
  );

  await altaDeUsuario(base);
  await assert.rejects(
    () => altaDeUsuario({ ...base, nombre: 'Otra persona' }),
    (error) => {
      assert.equal(error.codigo, 'EMAIL_YA_REGISTRADO');
      assert.equal(error.estadoHttp, 409);
      return true;
    },
  );

  // El email se normaliza igual que en el registro público: esta alta choca con la anterior.
  await assert.rejects(
    () => altaDeUsuario({ ...base, email: '  REPETIDO@TaxII.test ' }),
    (error) => {
      assert.equal(error.codigo, 'EMAIL_YA_REGISTRADO');
      return true;
    },
  );

  await assert.rejects(() => altaDeUsuario({ ...base, email: 'nuevo@taxii.test', contrasena: 'corta' }));
});
