import { expect, type Page } from '@playwright/test';

/**
 * Fija origen y destino tocando el mapa, que es la única forma que la pantalla ofrece.
 *
 * Antes estos pasos escribían latitud y longitud en cuatro campos. Esos campos siguen
 * existiendo, pero sólo como camino degradado: aparecen cuando Leaflet no carga. Con el mapa
 * andando no están en el DOM, así que un `fill` sobre ellos espera para siempre.
 *
 * El test no elige las coordenadas: salen de dónde cae el clic. Sí importa que el origen
 * quede sobre el centro del mapa, porque ese centro es el mismo punto que `ORIGEN` —donde los
 * ayudantes reportan la posición del conductor— y el despacho busca candidatos por radio.
 */
export async function fijarOrigenYDestinoEnElMapa(page: Page): Promise<void> {
  const mapa = page.getByRole('application', { name: /^Mapa para seleccionar/ });
  await expect(mapa).toBeVisible();
  // La cortina de «Cargando mapa…» tapa el contenedor hasta que Leaflet termina de montarse.
  // Sin esperar a que se vaya, el clic cae en la cortina y el mapa no lo recibe.
  await expect(page.getByText('Cargando mapa…')).toBeHidden();

  const caja = await mapa.boundingBox();
  if (!caja) {
    throw new Error('El mapa no tiene caja: no se puede calcular dónde tocar.');
  }

  // Se evitan las esquinas: arriba a la izquierda está el control de zoom y abajo a la derecha
  // la atribución de OpenStreetMap, y un clic ahí no fija ningún punto.
  await mapa.click({ position: { x: caja.width / 2, y: caja.height / 2 } });
  await expect(page.getByText('Tocá el mapa de abajo para fijar el origen')).toBeHidden();

  await page.getByRole('button', { name: 'Editar destino' }).click();
  await mapa.click({ position: { x: caja.width / 2, y: caja.height / 4 } });
  await expect(page.getByText('Tocá el mapa de abajo para fijar el destino')).toBeHidden();
}
