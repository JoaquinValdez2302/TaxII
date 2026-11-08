import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { crearAppDePrueba, peticion, registrarYEntrar } from '../ayudas/app.js';
import {
  ErrorDeAutenticacion, ErrorDeAutorizacion, ErrorDeConflicto, ErrorDeDominio,
  ErrorDeTasa, ErrorDeValidacion, ErrorNoEncontrado,
} from '../../src/dominio/errores.js';

/**
 * Pruebas de contrato del cuerpo de error. El esquema `Error` de `openapi.yaml` declara
 * `codigo`, `mensaje` y `requestId` como obligatorios, así que toda respuesta de error debe
 * traer los tres.
 *
 * Cubren una regresión concreta: `ErrorDeDominio` dejaba el texto en `message` (heredado de
 * `Error`) y nunca asignaba `mensaje`, que es la propiedad que lee `manejarErrores`. El
 * resultado era que **todos** los errores de dominio de M1 a M6 viajaban sin mensaje legible
 * y la clave desaparecía del JSON, incumpliendo el contrato sin que ninguna prueba lo
 * notara: las demás verifican `codigo` y el estado HTTP, nunca el mensaje.
 *
 * Los casos HTTP de abajo son todos errores de dominio, salvo los dos últimos, que recorren
 * las ramas de `manejarErrores` que no pasan por `ErrorDeDominio` (Zod y JSON mal formado).
 */

const OBLIGATORIOS = ['codigo', 'mensaje', 'requestId'];

function verificarCuerpoDeError(respuesta, contexto) {
  assert.ok(respuesta.cuerpo?.error, `${contexto}: la respuesta no trae objeto error`);
  for (const campo of OBLIGATORIOS) {
    assert.ok(
      Object.hasOwn(respuesta.cuerpo.error, campo),
      `${contexto}: falta el campo obligatorio "${campo}" (estado ${respuesta.estado})`,
    );
    assert.equal(
      typeof respuesta.cuerpo.error[campo], 'string',
      `${contexto}: "${campo}" debe ser un texto`,
    );
    assert.ok(
      respuesta.cuerpo.error[campo].length > 0,
      `${contexto}: "${campo}" no puede estar vacío`,
    );
  }
}

test('toda clase de error de dominio expone mensaje además de message', () => {
  const casos = [
    new ErrorDeDominio({ codigo: 'CUALQUIERA', mensaje: 'texto base' }),
    new ErrorDeValidacion('CUALQUIERA', 'texto de validación'),
    new ErrorDeAutenticacion(),
    new ErrorDeAutorizacion(),
    new ErrorNoEncontrado(),
    new ErrorDeConflicto('CUALQUIERA', 'texto de conflicto'),
    new ErrorDeTasa(),
  ];

  for (const error of casos) {
    assert.equal(
      typeof error.mensaje, 'string',
      `${error.name}: "mensaje" debe ser un texto, es ${typeof error.mensaje}`,
    );
    assert.ok(error.mensaje.length > 0, `${error.name}: "mensaje" no puede estar vacío`);
    // `message` sigue sirviendo para logs y stacks, y debe decir lo mismo.
    assert.equal(error.message, error.mensaje, `${error.name}: message y mensaje deben coincidir`);
  }
});

test('el mensaje sobrevive a la serialización JSON', () => {
  // `message` es no enumerable en `Error`, así que `JSON.stringify` lo descarta. Ésta es la
  // razón de fondo por la que la clave desaparecía del cuerpo de la respuesta.
  const error = new ErrorNoEncontrado('VIAJE_NO_ENCONTRADO', 'El viaje no existe.');
  const cuerpo = JSON.parse(JSON.stringify({
    error: { codigo: error.codigo, mensaje: error.mensaje, requestId: 'r-1' },
  }));

  assert.equal(cuerpo.error.mensaje, 'El viaje no existe.');
});

test('los errores de dominio sobre HTTP cumplen el esquema Error del contrato', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const pasajero = await registrarYEntrar(app, {
    email: `contrato-${randomUUID()}@test.local`, rol: 'pasajero',
  });

  const casos = [
    {
      // ErrorDeAutenticacion NO_AUTENTICADO
      nombre: '401 sin credenciales',
      esperado: 401,
      peticion: () => peticion(app.baseUrl, '/viajes/me/activo'),
    },
    {
      // ErrorDeAutenticacion por token ilegible
      nombre: '401 con token inválido',
      esperado: 401,
      peticion: () => peticion(app.baseUrl, '/viajes/me/activo', { token: 'no-es-un-token' }),
    },
    {
      // ErrorDeAutorizacion ROL_INSUFICIENTE: /despacho/ofertas/me es sólo de choferes.
      nombre: '403 por rol insuficiente',
      esperado: 403,
      peticion: () => peticion(app.baseUrl, '/despacho/ofertas/me', { token: pasajero.token }),
    },
    {
      // ErrorNoEncontrado VIAJE_NO_ENCONTRADO
      nombre: '404 por recurso inexistente',
      esperado: 404,
      peticion: () => peticion(app.baseUrl, `/viajes/${randomUUID()}`, { token: pasajero.token }),
    },
    {
      // No es un error de dominio: lo arma el 404 final de crearApp.
      nombre: '404 por ruta inexistente',
      esperado: 404,
      peticion: () => peticion(app.baseUrl, '/ruta/que/no/existe'),
    },
    {
      // Rama ZodError de manejarErrores: DATOS_INVALIDOS con detalles.
      nombre: '400 por datos inválidos',
      esperado: 400,
      peticion: () => peticion(app.baseUrl, '/despacho/solicitudes', {
        method: 'POST', token: pasajero.token, body: { origen: 'cualquier cosa' },
      }),
    },
    {
      // Rama entity.parse.failed de manejarErrores: JSON_INVALIDO.
      nombre: '400 por JSON mal formado',
      esperado: 400,
      peticion: async () => {
        const respuesta = await fetch(`${app.baseUrl}/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{ esto no es json',
        });
        return { estado: respuesta.status, cuerpo: await respuesta.json() };
      },
    },
  ];

  for (const caso of casos) {
    const respuesta = await caso.peticion();
    assert.equal(respuesta.estado, caso.esperado, `${caso.nombre}: estado inesperado`);
    verificarCuerpoDeError(respuesta, caso.nombre);
  }
});

test('el cuerpo de error no filtra detalles internos', async (t) => {
  const app = await crearAppDePrueba();
  t.after(() => app.cerrar());

  const pasajero = await registrarYEntrar(app, {
    email: `contrato-${randomUUID()}@test.local`, rol: 'pasajero',
  });
  const respuesta = await peticion(app.baseUrl, `/viajes/${randomUUID()}`, {
    token: pasajero.token,
  });

  assert.equal(respuesta.estado, 404);
  const serializado = JSON.stringify(respuesta.cuerpo);
  assert.ok(!serializado.includes('stack'), 'no debe exponer el stack');
  assert.ok(!/ at \w/.test(serializado), 'no debe exponer trazas');
  assert.deepEqual(
    Object.keys(respuesta.cuerpo.error).sort(),
    ['codigo', 'mensaje', 'requestId'],
    'sin detalles, el error trae exactamente los tres campos del contrato',
  );
});
