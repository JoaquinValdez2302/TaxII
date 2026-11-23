import { expect, test } from '@playwright/test';
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  OPERADOR_EMAIL,
  OPERADOR_PASSWORD,
  PASAJERO_EMAIL,
  PASAJERO_PASSWORD,
  iniciarSesion
} from './helpers/api';

test('el panel del administrador muestra su identidad y las acciones previstas', async ({
  page
}) => {
  await iniciarSesion(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/admin(?:\?|$)/);
  await expect(page.getByText('Administración')).toBeVisible();
  await expect(page.getByText(`Hola, Administrador`)).toBeVisible();
  await expect(page.getByText('Ingresaste como Administrador.')).toBeVisible();
  await expect(page.locator('#contenido-principal').getByText(ADMIN_EMAIL)).toBeVisible();
  await expect(page.getByText('Revisar y habilitar conductores y vehículos.')).toBeVisible();
  await expect(page.getByText('Bloquear o reactivar cuentas de usuario.')).toBeVisible();
  await expect(page.getByText('Auditar las revisiones administrativas.')).toBeVisible();
  await expect(page.getByRole('complementary').getByText('Pronto').first()).toBeVisible();
});

test('el panel del operador muestra las colas de operación', async ({ page }) => {
  await iniciarSesion(page, OPERADOR_EMAIL, OPERADOR_PASSWORD);
  await expect(page).toHaveURL(/\/operador(?:\?|$)/);

  await expect(page.getByRole('heading', { name: 'Operación de viajes' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Colas de operación' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Viajes' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tab', { name: 'Solicitudes' })).toBeVisible();
  await expect(page.getByLabel('Estado del viaje')).toHaveValue('activo');
  await expect(page.getByRole('button', { name: /Actualiz/ })).toBeVisible();
  await expect(page.locator('summary').filter({ hasText: 'Filtros avanzados' })).toBeVisible();

  // La cola llega a su estado final sin depender de viajes sembrados por otras pruebas.
  await expect(page.getByText(/Mostrando \d+ de \d+ viajes|No hay viajes/)).toBeVisible({
    timeout: 30_000
  });

  await page.getByRole('tab', { name: 'Solicitudes' }).click();
  await expect(page.getByLabel('Estado de la solicitud')).toHaveValue('buscando');
  await expect(page.getByLabel('Usuario cliente (UUID, opcional)')).toBeVisible();
  await expect(page.getByText(/Mostrando \d+ de \d+ solicitudes|No hay solicitudes/)).toBeVisible({
    timeout: 30_000
  });
});

test('el guardián de rutas devuelve a cada rol a su panel', async ({ browser }) => {
  const contextoAdmin = await browser.newContext();
  const contextoPasajero = await browser.newContext();
  const admin = await contextoAdmin.newPage();
  const pasajero = await contextoPasajero.newPage();

  try {
    await iniciarSesion(admin, ADMIN_EMAIL, ADMIN_PASSWORD);
    await admin.goto('/operador');
    await expect(admin).toHaveURL(/\/admin(?:\?|$)/, { timeout: 15_000 });

    await iniciarSesion(pasajero, PASAJERO_EMAIL, PASAJERO_PASSWORD);
    await pasajero.goto('/admin');
    await expect(pasajero).toHaveURL(/\/pasajero(?:\?|$)/, { timeout: 15_000 });
  } finally {
    await contextoAdmin.close();
    await contextoPasajero.close();
  }
});
