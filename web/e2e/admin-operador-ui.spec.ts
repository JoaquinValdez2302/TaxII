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

test('el panel del administrador muestra su identidad y las acciones previstas', async ({ page }) => {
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

test('el panel del operador muestra su identidad y las acciones previstas', async ({ page }) => {
  await iniciarSesion(page, OPERADOR_EMAIL, OPERADOR_PASSWORD);
  await expect(page).toHaveURL(/\/operador(?:\?|$)/);
  await expect(page.getByText('Operación de viajes')).toBeVisible();
  await expect(page.getByText('Hola, Operador')).toBeVisible();
  await expect(page.getByText('Ingresaste como Operador.')).toBeVisible();
  await expect(page.locator('#contenido-principal').getByText(OPERADOR_EMAIL)).toBeVisible();
  await expect(page.getByText('Consultar viajes activos y su estado.')).toBeVisible();
  await expect(page.getByText('Revisar el historial de transiciones.')).toBeVisible();
  await expect(
    page.getByText('Atender cancelaciones que requieran intervención.')
  ).toBeVisible();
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
