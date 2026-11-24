import { expect, test } from '@playwright/test';
import {
  DESTINO,
  ORIGEN,
  PASSWORD,
  actualizarUbicacionConductor,
  iniciarSesion,
  leerCodigo,
  prepararConductor,
  prepararPasajero
} from './helpers/api';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:5173';

test('pasajero y conductor completan un viaje desde la interfaz', async ({ browser }) => {
  const conductor = await prepararConductor();
  const pasajero = await prepararPasajero();
  const contextoPasajero = await browser.newContext({ baseURL: BASE_URL });
  const contextoConductor = await browser.newContext({ baseURL: BASE_URL });
  const paginaPasajero = await contextoPasajero.newPage();
  const paginaConductor = await contextoConductor.newPage();

  try {
    await iniciarSesion(paginaPasajero, pasajero.email, PASSWORD);
    await iniciarSesion(paginaConductor, conductor.email, PASSWORD);
    await paginaConductor.goto('/chofer/ofertas');
    await actualizarUbicacionConductor(conductor.token);

    await paginaPasajero.goto('/pasajero/pedir');
    await expect(paginaPasajero.getByRole('form', { name: 'Solicitar viaje' })).toBeVisible();
    await paginaPasajero.getByLabel('Origen: latitud').fill(String(ORIGEN.latitud));
    await paginaPasajero.getByLabel('Origen: longitud').fill(String(ORIGEN.longitud));
    await paginaPasajero.getByLabel('Destino: latitud').fill(String(DESTINO.latitud));
    await paginaPasajero.getByLabel('Destino: longitud').fill(String(DESTINO.longitud));
    await paginaPasajero.getByLabel('Tipo de vehículo').selectOption('auto');
    await paginaPasajero.getByLabel('Plazas').selectOption('1');
    await paginaPasajero.getByRole('button', { name: 'Pedir viaje' }).click();
    await expect(paginaPasajero.getByText('Buscando un conductor…')).toBeVisible();

    await expect(paginaConductor.getByRole('button', { name: 'Aceptar' })).toBeVisible({
      timeout: 30_000
    });
    await paginaConductor.getByRole('button', { name: 'Aceptar' }).click();
    await expect(paginaConductor).toHaveURL(/\/chofer\/viaje\//, { timeout: 30_000 });
    await expect(paginaPasajero.getByText('¡Conductor asignado!')).toBeVisible({ timeout: 30_000 });

    const idViaje = paginaConductor.url().split('/chofer/viaje/')[1]?.split(/[?#]/)[0];
    expect(idViaje).toBeTruthy();
    if (!idViaje) throw new Error('No se pudo obtener el id del viaje desde la URL del conductor.');

    await paginaPasajero.goto(`/pasajero/viaje/${idViaje}`);
    await expect(
      paginaPasajero.getByRole('heading', { name: 'Pasajeros del viaje' })
    ).toBeVisible();
    await expect(paginaPasajero.getByRole('heading', { name: 'Compartir viaje' })).toBeVisible();
    await expect(
      paginaPasajero.locator('code').filter({ hasText: '/pasajero/compartidos?viaje=' })
    ).toBeVisible();

    await paginaPasajero.getByRole('button', { name: 'Generar código de verificación' }).click();
    const codigo = await leerCodigo(paginaPasajero);

    await expect(
      paginaConductor.getByRole('button', { name: 'Llegué al punto de retiro' })
    ).toBeVisible();
    await paginaConductor.getByRole('button', { name: 'Llegué al punto de retiro' }).click();
    await expect(paginaConductor.getByRole('button', { name: 'Iniciar viaje' })).toBeVisible();
    await paginaConductor.getByLabel('Código de verificación').fill(codigo);
    await paginaConductor.getByRole('button', { name: 'Iniciar viaje' }).click();
    await expect(paginaConductor.getByRole('button', { name: 'Finalizar viaje' })).toBeVisible();

    const distancia = paginaConductor.getByLabel('Distancia recorrida (metros)');
    await expect(distancia).not.toHaveValue('');
    expect(Number(await distancia.inputValue())).toBeGreaterThanOrEqual(1);
    await paginaConductor.getByLabel('Duración (segundos, opcional)').fill('600');
    await paginaConductor.getByRole('button', { name: 'Finalizar viaje' }).click();
    await expect(paginaConductor.getByText('El viaje finalizó correctamente.')).toBeVisible();
    await expect(paginaPasajero.getByText(/El viaje terminó/)).toBeVisible({ timeout: 30_000 });
    await expect(paginaPasajero.getByRole('heading', { name: 'Acciones' })).toBeVisible();

    // M6 publica la transición por SSE antes de que M7 registre la tarifa final. Se recarga
    // la vista para comprobar el cargo ya creado sin depender del orden entre ambos pasos.
    await paginaPasajero.reload();
    await expect(paginaPasajero.getByRole('heading', { name: 'Acciones' })).toBeVisible({
      timeout: 30_000
    });
    await expect(paginaPasajero.getByRole('heading', { name: 'Tarifa del viaje' })).toBeVisible();
    await expect(
      paginaPasajero.getByRole('list', { name: 'Órdenes de cobro del viaje' })
    ).toBeVisible();
    await expect(paginaPasajero.getByRole('alert')).toHaveCount(0);

    await paginaPasajero.getByRole('link', { name: 'Calificar viaje' }).click();
    await expect(paginaPasajero).toHaveURL(/\/pasajero\/historial$/);
    const tarjetaViaje = paginaPasajero
      .locator('ul[aria-label="Viajes del historial"] li')
      .filter({ hasText: `Viaje #${idViaje.slice(0, 8)}` });
    await expect(tarjetaViaje).toBeVisible({ timeout: 30_000 });
    await tarjetaViaje.getByRole('button', { name: 'Calificar viaje' }).click();
    const formularioCalificacion = tarjetaViaje.getByRole('form', { name: 'Calificar viaje' });
    await formularioCalificacion.getByRole('button', { name: '5 estrellas' }).click();
    await formularioCalificacion
      .getByLabel('Comentario (opcional)')
      .fill('Viaje de prueba completado desde la interfaz.');
    await formularioCalificacion.getByRole('button', { name: 'Enviar calificación' }).click();
    await expect(paginaPasajero.getByText('Calificación enviada correctamente.')).toBeVisible({
      timeout: 30_000
    });
  } finally {
    await contextoPasajero.close();
    await contextoConductor.close();
  }
});
