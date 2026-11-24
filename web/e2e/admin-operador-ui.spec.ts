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

test('el panel del administrador muestra las colas de habilitación', async ({ page }) => {
  await iniciarSesion(page, ADMIN_EMAIL, ADMIN_PASSWORD);
  await expect(page).toHaveURL(/\/admin(?:\?|$)/);

  await expect(page.getByRole('heading', { name: 'Administración' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Secciones de administración' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Conductores' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByRole('tab', { name: 'Vehículos' })).toBeVisible();
  await expect(page.getByLabel('Estado de habilitación del conductor')).toHaveValue('pendiente');
  await expect(page.getByLabel('Estado operativo del conductor')).toHaveValue('todos');
  await expect(page.getByRole('button', { name: /Actualiz/ })).toBeVisible();

  // La cola llega a su estado final sin depender de perfiles sembrados por otras pruebas.
  await expect(page.getByText(/Mostrando \d+ de \d+ conductores|No hay conductores/)).toBeVisible({
    timeout: 30_000
  });

  await page.getByRole('tab', { name: 'Vehículos' }).click();
  await expect(page.getByLabel('Estado de habilitación del vehículo')).toHaveValue('pendiente');
  await expect(page.getByLabel('Usuario conductor (UUID, opcional)')).toBeVisible();
  await expect(page.getByText(/Mostrando \d+ de \d+ vehículos|No hay vehículos/)).toBeVisible({
    timeout: 30_000
  });

  await expect(page.getByRole('tab', { name: 'Cuentas' })).toBeVisible();
  await page.getByRole('tab', { name: 'Cuentas' }).click();
  await expect(page.getByRole('tab', { name: 'Cuentas' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByLabel('Rol')).toHaveValue('todos');
  await expect(page.getByLabel('Estado de la cuenta')).toHaveValue('todos');
  await expect(page.getByLabel('Buscar por nombre o email')).toHaveValue('');
  await expect(page.getByText(/Mostrando \d+ de \d+ cuentas|No hay cuentas/)).toBeVisible({
    timeout: 30_000
  });

  // El alta se abre y se cancela: la prueba no crea cuentas en la base sembrada.
  await page.getByRole('button', { name: 'Nueva cuenta', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Nueva cuenta' })).toBeVisible();

  // El formulario de alta convive con los filtros de la pestaña, que repiten las
  // etiquetas «Nombre», «Email» y «Rol»; se acota a su propio `<form>` para que
  // cada campo quede identificado sin ambigüedad.
  const formularioAlta = page.getByRole('form', { name: 'Nueva cuenta' });
  await expect(formularioAlta).toBeVisible();
  await expect(formularioAlta.getByLabel('Nombre', { exact: true })).toBeVisible();
  await expect(formularioAlta.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(formularioAlta.getByLabel('Contraseña', { exact: true })).toBeVisible();
  await expect(formularioAlta.getByLabel('Rol', { exact: true })).toBeVisible();

  await formularioAlta.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Nueva cuenta', exact: true })).toBeVisible();
  await expect(formularioAlta).toHaveCount(0);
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
