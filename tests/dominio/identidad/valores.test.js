import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizarEmail,
  validarContrasena,
  validarNombre,
} from '../../../src/dominio/identidad/valores.js';

test('normaliza el email quitando espacios y pasando a minúsculas', () => {
  assert.equal(normalizarEmail('  Persona@Ejemplo.COM '), 'persona@ejemplo.com');
});

test('rechaza emails inválidos', () => {
  for (const email of ['', 'sin-arroba', 'a@b', 'a b@c.com', null, 42]) {
    assert.throws(() => normalizarEmail(email), { codigo: 'EMAIL_INVALIDO' });
  }
});

test('acepta una contraseña con mayúscula, minúscula y número', () => {
  assert.equal(validarContrasena('Segura123'), 'Segura123');
});

test('rechaza contraseñas débiles o fuera de rango', () => {
  const invalidas = ['corta1A', 'sinmayuscula1', 'SINMINUSCULA1', 'SinNumero', 'A1'.repeat(40)];
  for (const contrasena of invalidas) {
    assert.throws(() => validarContrasena(contrasena), { codigo: 'CONTRASENA_INVALIDA' });
  }
});

test('valida el nombre', () => {
  assert.equal(validarNombre('  Ana  '), 'Ana');
  assert.throws(() => validarNombre('A'), { codigo: 'NOMBRE_INVALIDO' });
  assert.throws(() => validarNombre('   '), { codigo: 'NOMBRE_INVALIDO' });
  assert.throws(() => validarNombre(123), { codigo: 'NOMBRE_INVALIDO' });
});
