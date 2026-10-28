import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, Usuario } from '../../../src/dominio/identidad/Usuario.js';

function usuario(rol, id = 'u-1') {
  return new Usuario({
    id,
    email: 'persona@ejemplo.com',
    nombre: 'Persona',
    rol,
    hashContrasena: 'hash-secreto',
    estado: 'activo',
    creadoEn: new Date(),
    actualizadoEn: new Date(),
  });
}

test('sólo el administrador puede ver usuarios ajenos', () => {
  assert.equal(usuario(ROLES.PASAJERO).puedeVerA('otro'), false);
  assert.equal(usuario(ROLES.CHOFER).puedeVerA('otro'), false);
  assert.equal(usuario(ROLES.OPERADOR).puedeVerA('otro'), false);
  assert.equal(usuario(ROLES.ADMINISTRADOR).puedeVerA('otro'), true);
  assert.equal(usuario(ROLES.PASAJERO).puedeVerA('u-1'), true);
});

test('la representación pública no expone el hash de la contraseña', () => {
  const publico = usuario(ROLES.PASAJERO).aPublico();
  assert.equal(publico.hashContrasena, undefined);
  assert.equal(publico.email, 'persona@ejemplo.com');
});

test('un usuario bloqueado no está activo', () => {
  const bloqueado = usuario(ROLES.PASAJERO);
  bloqueado.estado = 'bloqueado';
  assert.equal(bloqueado.estaActivo(), false);
});
