import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizarTelefono,
  validarCanalComunicacion,
  validarComentario,
  validarCoordenadas,
  validarDireccion,
  validarEtiqueta,
  validarFechaNacimiento,
  validarPuntaje,
  validarTipoDireccion,
  validarTipoVehiculo,
} from '../../../src/dominio/clientes/valores.js';

test('normaliza teléfonos válidos y rechaza formatos inválidos', () => {
  assert.equal(normalizarTelefono('  +54 11 5555-1234 '), '+54 11 5555-1234');
  assert.equal(normalizarTelefono(''), null);
  assert.equal(normalizarTelefono(null), null);

  for (const telefono of ['123', 'abc12345', '+54 11 5555-1234 ext 9', 42]) {
    assert.throws(() => normalizarTelefono(telefono), { codigo: 'TELEFONO_INVALIDO' });
  }
});

test('valida fechas de nacimiento reales y no futuras', () => {
  const ahora = new Date('2026-10-30T12:00:00.000Z');
  assert.equal(validarFechaNacimiento('1990-02-28', ahora), '1990-02-28');
  assert.equal(validarFechaNacimiento('', ahora), null);

  for (const fecha of ['1990-02-30', '30-02-1990', '2027-01-01']) {
    assert.throws(() => validarFechaNacimiento(fecha, ahora), {
      codigo: 'FECHA_NACIMIENTO_INVALIDA',
    });
  }
});

test('valida etiquetas, direcciones y tipos de dirección', () => {
  assert.equal(validarEtiqueta('  Casa  '), 'Casa');
  assert.equal(validarDireccion('  Av. Siempre Viva 742  '), 'Av. Siempre Viva 742');
  assert.equal(validarTipoDireccion(), 'ambos');
  assert.equal(validarTipoDireccion('origen'), 'origen');

  assert.throws(() => validarEtiqueta('   '), { codigo: 'ETIQUETA_INVALIDA' });
  assert.throws(() => validarDireccion('   '), { codigo: 'DIRECCION_INVALIDA' });
  assert.throws(() => validarTipoDireccion('otro'), { codigo: 'TIPO_DIRECCION_INVALIDO' });
});

test('valida coordenadas en pares y dentro de rango', () => {
  assert.deepEqual(validarCoordenadas(), { latitud: null, longitud: null });
  assert.deepEqual(validarCoordenadas(-34.6, -58.4), { latitud: -34.6, longitud: -58.4 });

  assert.throws(() => validarCoordenadas(-34.6, null), { codigo: 'COORDENADAS_INVALIDAS' });
  assert.throws(() => validarCoordenadas(91, 10), { codigo: 'COORDENADAS_INVALIDAS' });
});

test('valida preferencias y calificaciones', () => {
  assert.equal(validarTipoVehiculo(), 'cualquiera');
  assert.equal(validarCanalComunicacion(), 'email');
  assert.equal(validarPuntaje(5), 5);
  assert.equal(validarComentario('  Excelente  '), 'Excelente');

  assert.throws(() => validarTipoVehiculo('avion'), { codigo: 'TIPO_VEHICULO_INVALIDO' });
  assert.throws(() => validarCanalComunicacion('fax'), {
    codigo: 'CANAL_COMUNICACION_INVALIDO',
  });
  assert.throws(() => validarPuntaje(6), { codigo: 'PUNTAJE_INVALIDO' });
  assert.throws(() => validarComentario('x'.repeat(501)), { codigo: 'COMENTARIO_INVALIDO' });
});
