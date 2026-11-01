import test from 'node:test';
import assert from 'node:assert/strict';
import { documentoVigente, fechaISO, telefonoConductor, validarVehiculo } from '../../../src/dominio/conductores/valores.js';

const ahora = new Date('2026-11-01T12:00:00.000Z');

test('la capacidad de pasajeros respeta el tipo de vehículo y el acceso compartido', () => {
  const auto = validarVehiculo({
    tipo: 'auto', patente: 'ab123cd', marca: 'Toyota', modelo: 'Etios',
    anio: 2020, capacidadPasajeros: 4, accesible: true,
  }, ahora);
  assert.equal(auto.patente, 'AB123CD');
  assert.equal(auto.capacidadPasajeros, 4);
  assert.throws(() => validarVehiculo({ ...auto, tipo: 'moto' }, ahora));
  assert.throws(() => validarVehiculo({ ...auto, capacidadPasajeros: 7 }, ahora));
  assert.throws(() => validarVehiculo({ ...auto, anio: 2030 }, ahora));
});

test('documentos: fechas reales y vigencia hasta el final del día', () => {
  assert.equal(fechaISO('2028-02-29'), '2028-02-29');
  assert.throws(() => fechaISO('2027-02-29'));
  assert.equal(documentoVigente({ venceEn: '2026-11-01' }, ahora), true);
  assert.equal(documentoVigente({ venceEn: '2026-10-31' }, ahora), false);
});

test('teléfono de conductor: admite formato internacional y rechaza texto arbitrario', () => {
  assert.equal(telefonoConductor('+54 11 4444-3333'), '+54 11 4444-3333');
  assert.throws(() => telefonoConductor('sólo letras'));
  assert.throws(() => telefonoConductor('123'));
});
