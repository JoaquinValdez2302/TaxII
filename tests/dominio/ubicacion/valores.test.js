import test from 'node:test';
import assert from 'node:assert/strict';
import {
  celdasCercanas, codificarGeohash, decodificarGeohash, distanciaHaversine,
  duracionEstimada, exactitudValida, rumboValido,
} from '../../../src/dominio/ubicacion/valores.js';

test('codificarGeohash devuelve una cadena de la precisión pedida en base32', () => {
  const geohash = codificarGeohash(-34.6037, -58.3816, 6);
  assert.equal(geohash.length, 6);
  assert.match(geohash, /^[0123456789bcdefghjkmnpqrstuvwxyz]{6}$/);
});

test('codificarGeohash es determinista y sensible a la precisión', () => {
  const a = codificarGeohash(-34.6037, -58.3816, 6);
  const b = codificarGeohash(-34.6037, -58.3816, 6);
  assert.equal(a, b);
  const corto = codificarGeohash(-34.6037, -58.3816, 4);
  assert.equal(corto, a.slice(0, 4));
});

test('decodificarGeohash devuelve el centro de la celda y puntos cercanos comparten prefijo', () => {
  const celda = decodificarGeohash('69y7pk');
  assert.ok(celda);
  assert.ok(Math.abs(celda.latitudCentro - (-34.6)) < 1);
  assert.ok(Math.abs(celda.longitudCentro - (-58.4)) < 1);

  const cerca = codificarGeohash(-34.6037, -58.3816, 6);
  const muyCerca = codificarGeohash(-34.6039, -58.3817, 6);
  assert.equal(cerca.slice(0, 5), muyCerca.slice(0, 5));
});

test('decodificarGeohash rechaza caracteres fuera del alfabeto', () => {
  assert.equal(decodificarGeohash('69y7pa'), null);
});

test('distanciaHaversine es cero para el mismo punto y simétrica', () => {
  const a = { latitud: -34.6037, longitud: -58.3816 };
  assert.equal(distanciaHaversine(a, a), 0);
  const b = { latitud: -34.6137, longitud: -58.3916 };
  const ida = distanciaHaversine(a, b);
  const vuelta = distanciaHaversine(b, a);
  assert.ok(Math.abs(ida - vuelta) < 1e-9);
  assert.ok(ida > 0);
});

test('distanciaHaversine se aproxima a la distancia conocida sobre el ecuador', () => {
  const unGradoLongitud = distanciaHaversine(
    { latitud: 0, longitud: 0 },
    { latitud: 0, longitud: 1 },
  );
  assert.ok(Math.abs(unGradoLongitud - 111_195) < 1_000, `distancia: ${unGradoLongitud}`);
  const unGradoLatitud = distanciaHaversine(
    { latitud: 0, longitud: 0 },
    { latitud: 1, longitud: 0 },
  );
  assert.ok(Math.abs(unGradoLatitud - 110_574) < 1_000, `distancia: ${unGradoLatitud}`);
});

test('duracionEstimada usa la velocidad media y nunca baja de un segundo', () => {
  assert.equal(duracionEstimada(0, 25), 1);
  const segundos = duracionEstimada(6_944, 25);
  assert.ok(Math.abs(segundos - 1_000) < 5, `segundos: ${segundos}`);
});

test('exactitudValida y rumboValido aceptan nulo y rechazan valores fuera de rango', () => {
  assert.equal(exactitudValida(null), true);
  assert.equal(exactitudValida(12.5), true);
  assert.equal(exactitudValida(-1), false);
  assert.equal(rumboValido(null), true);
  assert.equal(rumboValido(359.9), true);
  assert.equal(rumboValido(360), false);
});

test('celdasCercanas incluye la celda del origen y cubre el radio pedido', () => {
  const origen = { latitud: -34.6037, longitud: -58.3816 };
  const propia = codificarGeohash(origen.latitud, origen.longitud, 6);
  const celdas = celdasCercanas(origen.latitud, origen.longitud, 1_000, 6);
  assert.ok(celdas.includes(propia));
  const unicas = new Set(celdas);
  assert.equal(unicas.size, celdas.length);
  const pasos = Math.ceil(1_000 / 611) + 1;
  assert.ok(celdas.length <= (pasos * 2 + 1) ** 2);
});

test('celdasCercanas cubre un punto exactamente sobre el borde del radio', () => {
  const latitud = -34.6037;
  const longitud = -58.3816;
  const radio = 1_500;
  const destino = { latitud: latitud - 0.013, longitud };
  const celdas = celdasCercanas(latitud, longitud, radio, 6);
  assert.ok(celdas.includes(codificarGeohash(destino.latitud, destino.longitud, 6)));
});
