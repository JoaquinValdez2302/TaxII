import test from 'node:test';
import assert from 'node:assert/strict';
import { validarEntorno } from '../../src/config/entorno.js';

/**
 * Las banderas booleanas del entorno se deciden por `if (entorno.LA_BANDERA)`, así que no
 * alcanza con que el valor sea correcto: tiene que ser un **booleano**. Un string 'false' es
 * truthy y activa silenciosamente lo que debía quedar apagado.
 *
 * Esto cubre una regresión concreta: con `booleanTexto.default('false')`, Zod 4 devuelve el
 * valor por omisión sin pasarlo por el `enum` ni por el `transform`, así que la bandera
 * ausente quedaba siendo el string 'false'. Consecuencias observadas: la siembra de usuarios
 * de prueba corría siempre (incluidas las credenciales de administrador publicadas en el
 * README), `trust proxy` quedaba activo sin pedirlo —lo que deja al limitador de login
 * confiando en un `X-Forwarded-For` falsificable— y en producción el arranque fallaba porque
 * la propia validación veía SEMILLA_AL_ARRANCAR como activa.
 *
 * El caso que importa es el de la bandera AUSENTE: pasada explícitamente, incluso con el bug
 * el valor se parseaba bien. Por eso cada bandera se prueba en los tres estados.
 */

const BASE = Object.freeze({
  NODE_ENV: 'test',
  PERSISTENCIA: 'memoria',
  JWT_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres-000',
});

const BANDERAS = ['SEMILLA_AL_ARRANCAR', 'CONFIAR_EN_PROXY'];

test('las banderas booleanas ausentes valen false, no el string "false"', () => {
  const entorno = validarEntorno({ ...BASE });

  for (const bandera of BANDERAS) {
    assert.equal(
      typeof entorno[bandera], 'boolean',
      `${bandera} debe ser booleano cuando falta, es ${typeof entorno[bandera]}`,
    );
    assert.equal(entorno[bandera], false, `${bandera} debe quedar apagada por omisión`);
    // La prueba de fondo: el string 'false' pasaría las dos de arriba si fuese booleano,
    // pero no esta, que es exactamente cómo lo consume el código.
    assert.ok(!entorno[bandera], `${bandera} ausente no puede ser truthy`);
  }
});

test('las banderas booleanas explícitas se convierten a booleano', () => {
  for (const bandera of BANDERAS) {
    const encendida = validarEntorno({ ...BASE, [bandera]: 'true' });
    assert.equal(encendida[bandera], true, `${bandera}='true' debe ser true`);

    const apagada = validarEntorno({ ...BASE, [bandera]: 'false' });
    assert.equal(apagada[bandera], false, `${bandera}='false' debe ser false`);
    assert.equal(typeof apagada[bandera], 'boolean');
  }
});

test('un valor que no es true ni false se rechaza en lugar de interpretarse', () => {
  for (const bandera of BANDERAS) {
    for (const valor of ['1', 'si', 'TRUE', '']) {
      assert.throws(
        () => validarEntorno({ ...BASE, [bandera]: valor }),
        /Configuración inválida/,
        `${bandera}=${JSON.stringify(valor)} debería rechazarse`,
      );
    }
  }
});

test('la siembra sigue prohibida en producción, y permitida al estar ausente', () => {
  const produccion = {
    ...BASE,
    NODE_ENV: 'production',
    JWT_SECRET: 'un-secreto-de-produccion-largo-y-propio-0000',
  };

  assert.throws(
    () => validarEntorno({ ...produccion, SEMILLA_AL_ARRANCAR: 'true' }),
    /SEMILLA_AL_ARRANCAR/,
  );

  // Y el caso que el bug rompía: sin la variable, producción tiene que poder arrancar.
  const sinBandera = validarEntorno({ ...produccion });
  assert.equal(sinBandera.SEMILLA_AL_ARRANCAR, false);
});
