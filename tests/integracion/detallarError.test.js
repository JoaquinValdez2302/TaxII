import test from 'node:test';
import assert from 'node:assert/strict';
import { detallarError } from '../../src/infra/observabilidad/detallarError.js';

/**
 * `detallarError` existe para que los scripts de preparación digan qué pasó. Si alguna vez
 * devuelve vacío, el síntoma es una línea "Error durante la preparación:" sin nada detrás, que
 * es justo lo que hacía antes y lo que deja a cualquiera adivinando. De ahí que cada caso
 * verifique que el texto no esté vacío además de su contenido.
 */

test('un AggregateError de conexión expone las causas, no una línea vacía', () => {
  // Al conectar a `localhost`, Node prueba ::1 y 127.0.0.1 y agrupa ambos fallos. El
  // AggregateError resultante tiene `message` vacío: éste es el caso que motivó el helper.
  const agregado = new AggregateError([
    Object.assign(new Error('connect ECONNREFUSED ::1:5432'), { code: 'ECONNREFUSED' }),
    Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }),
  ]);

  assert.equal(agregado.message, '', 'premisa del test: el AggregateError no trae mensaje');

  const detalle = detallarError(agregado);
  assert.ok(detalle.length > 0, 'no puede quedar vacío');
  assert.match(detalle, /ECONNREFUSED/);
  assert.match(detalle, /::1:5432/);
  assert.match(detalle, /127\.0\.0\.1:5432/);
});

test('incluye el código del error, que en pg es lo que identifica el motivo', () => {
  const detalle = detallarError(
    Object.assign(new Error('password authentication failed'), { code: '28P01' }),
  );
  assert.match(detalle, /password authentication failed/);
  assert.match(detalle, /28P01/);
});

test('sigue la cadena de causas', () => {
  const detalle = detallarError(new Error('falló la migración', {
    cause: Object.assign(new Error('relation "viajes.viajes" does not exist'), { code: '42P01' }),
  }));
  assert.match(detalle, /falló la migración/);
  assert.match(detalle, /does not exist/);
  assert.match(detalle, /42P01/);
});

test('nunca devuelve vacío para un error sin mensaje, ni rompe con entradas raras', () => {
  assert.ok(detallarError(new Error('')).length > 0, 'un Error sin mensaje debe decir algo');
  assert.equal(detallarError('se rompió'), 'se rompió');
  assert.equal(detallarError(null), '');
  assert.equal(detallarError(undefined), '');

  // Una `cause` que apunta a sí misma no debe colgar el proceso.
  const ciclico = new Error('');
  ciclico.cause = ciclico;
  assert.ok(detallarError(ciclico).length > 0);
});
