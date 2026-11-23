import test from 'node:test';
import assert from 'node:assert/strict';
import {
  redactarCampos,
  redactarError,
  redactarTexto,
} from '../../src/infra/observabilidad/redaccion.js';

test('redacta claves sensibles y datos personales', () => {
  const resultado = redactarCampos({
    authorization: 'Bearer no-debe-salir',
    token: 'glc_abcdefghijklmnop',
    password: 'secreto',
    email: 'persona@example.test',
    latitud: -34.6,
    longitud: -58.4,
    ruta: '/despacho/solicitudes',
    anidado: { contrasena: 'otra', valor: 1 },
  });

  assert.equal(resultado.authorization, '[REDACTADO]');
  assert.equal(resultado.token, '[REDACTADO]');
  assert.equal(resultado.password, '[REDACTADO]');
  assert.equal(resultado.email, '[REDACTADO]');
  assert.equal(resultado.latitud, '[REDACTADO]');
  assert.equal(resultado.longitud, '[REDACTADO]');
  assert.equal(resultado.ruta, '/despacho/solicitudes');
  assert.equal(resultado.anidado.contrasena, '[REDACTADO]');
  assert.equal(resultado.anidado.valor, 1);
});

test('redacta el token QR de inicio bajo ambas grafías', () => {
  const token = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-' +
    '0123456789';
  const resultado = redactarCampos({
    qrToken: token,
    tokenQr: token,
    anidado: { qr_token: token },
  });

  assert.equal(resultado.qrToken, '[REDACTADO]');
  assert.equal(resultado.tokenQr, '[REDACTADO]');
  assert.equal(resultado.anidado.qr_token, '[REDACTADO]');
});

test('redacta credenciales embebidas en texto libre', () => {
  const texto = redactarTexto(
    'Authorization=Basic abcdefghijklmnop Bearer abcdefghijklmnop glc_abcdefghijklmnop',
  );

  assert.ok(!texto.includes('abcdefghijklmnop'));
  assert.ok(!texto.includes('glc_'));
  assert.match(texto, /\[REDACTED\]/);
});

test('redactarError conserva nombre y mensaje saneado', () => {
  const error = new Error('falló con Bearer abcdefghijklmnop');
  const resultado = redactarError(error);

  assert.equal(resultado.nombre, 'Error');
  assert.ok(!resultado.mensaje.includes('abcdefghijklmnop'));
});

test('soporta referencias circulares sin romper', () => {
  const objeto = { nombre: 'ok' };
  objeto.self = objeto;
  const resultado = redactarCampos(objeto);

  assert.equal(resultado.nombre, 'ok');
  assert.equal(resultado.self, '[CIRCULAR]');
});
