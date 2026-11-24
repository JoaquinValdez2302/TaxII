import { expect, test } from '@playwright/test';
import { DESTINO, ORIGEN, PASAJERO_EMAIL, PASAJERO_PASSWORD, iniciarSesion } from './helpers/api';

const VIAJE_INEXISTENTE = '00000000-0000-4000-8000-000000000000';

test('un pasajero cotiza sumarse a un viaje inexistente y valida el identificador', async ({
  page
}) => {
  const solicitudesCotizacion: string[] = [];
  const respuestasCotizacion: number[] = [];

  page.on('request', (solicitud) => {
    if (solicitud.method() === 'POST' && solicitud.url().includes('/pasajeros/cotizacion')) {
      solicitudesCotizacion.push(solicitud.url());
    }
  });
  page.on('response', (respuesta) => {
    if (
      respuesta.request().method() === 'POST' &&
      respuesta.url().includes('/pasajeros/cotizacion')
    ) {
      respuestasCotizacion.push(respuesta.status());
    }
  });

  await iniciarSesion(page, PASAJERO_EMAIL, PASAJERO_PASSWORD);
  await page.goto(`/pasajero/compartidos?viaje=${VIAJE_INEXISTENTE}`);

  await expect(page.getByRole('heading', { name: 'El viaje al que te sumás' })).toBeVisible();
  await expect(page.getByText('Cargamos el identificador desde el enlace')).toBeVisible();
  const campoViaje = page.getByLabel('Identificador del viaje');
  await expect(campoViaje).toHaveValue(VIAJE_INEXISTENTE);

  await page.getByLabel('Origen: latitud').fill(String(ORIGEN.latitud));
  await page.getByLabel('Origen: longitud').fill(String(ORIGEN.longitud));
  await page.getByLabel('Destino: latitud').fill(String(DESTINO.latitud));
  await page.getByLabel('Destino: longitud').fill(String(DESTINO.longitud));

  // El UUID tiene formato válido pero no existe: el error lo devuelve el backend.
  await page.getByRole('button', { name: 'Cotizar' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'No encontramos un viaje con ese identificador' })
  ).toBeVisible({ timeout: 20_000 });
  expect(solicitudesCotizacion).toHaveLength(1);
  expect(respuestasCotizacion).toEqual([404]);

  // Un identificador inválido se frena en la validación del formulario: no hay request.
  const solicitudesAntes = solicitudesCotizacion.length;
  await campoViaje.fill('no-es-un-uuid');
  await page.getByRole('button', { name: 'Cotizar' }).click();
  await expect(page.getByText('El identificador del viaje no es un UUID válido.')).toBeVisible();
  expect(solicitudesCotizacion).toHaveLength(solicitudesAntes);

  await expect(page.getByRole('heading', { name: 'El viaje al que te sumás' })).toBeVisible();
});
