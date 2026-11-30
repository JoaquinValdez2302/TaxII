import { describe, expect, it } from 'vitest';
import { esquemaRecorrido } from './esquemas.js';

/**
 * Este caso vivía en el test de los helpers de coordenadas, que estaban en esta misma feature.
 * Cuando el mapa y los helpers se movieron a `$lib/mapa/`, quedó importando el esquema del
 * despacho desde una carpeta compartida. Vive acá, que es donde está el esquema que prueba.
 */
describe('esquemas del despacho', () => {
  it('rechaza origen y destino en el mismo punto', () => {
    const punto = { latitud: '-34.6037', longitud: '-58.3816', direccion: '' };
    const resultado = esquemaRecorrido.safeParse({ origen: punto, destino: punto });

    expect(resultado.success).toBe(false);
    if (!resultado.success) {
      expect(resultado.error.issues[0]?.message).toBe('El destino debe ser distinto del origen.');
    }
  });

  it('acepta un recorrido con origen y destino distintos', () => {
    const resultado = esquemaRecorrido.safeParse({
      origen: { latitud: '-34.6037', longitud: '-58.3816', direccion: '' },
      destino: { latitud: '-34.6158', longitud: '-58.4333', direccion: 'Trabajo' }
    });

    expect(resultado.success).toBe(true);
  });
});
