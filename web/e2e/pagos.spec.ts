import { expect, test, type Page } from '@playwright/test';
import { PASSWORD, iniciarSesion, prepararPasajero } from './helpers/api';

async function agregarMetodo(page: Page, tarjeta: string, alias: string): Promise<void> {
  await page.getByRole('button', { name: 'Agregar método de pago', exact: true }).click();

  const formulario = page.getByRole('form', { name: 'Agregar método de pago' });
  await expect(formulario).toBeVisible();
  await formulario.getByLabel('Tarjeta simulada').selectOption({ label: tarjeta });
  await formulario.getByLabel('Alias (opcional)').fill(alias);
  await formulario.getByRole('button', { name: 'Agregar método', exact: true }).click();

  await expect(page.getByText('Método de pago agregado.')).toBeVisible();
}

test('el pasajero administra sus tarjetas simuladas y consulta el historial de pagos', async ({
  page
}) => {
  const pasajero = await prepararPasajero();
  await iniciarSesion(page, pasajero.email, PASSWORD);
  await page.goto('/pasajero/pagos');

  await expect(page.getByRole('heading', { name: 'Pagos' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Métodos', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  );

  await agregarMetodo(page, 'Visa simulada · 4242', 'Personal');

  const visa = page.getByRole('heading', { name: /Visa/ });
  await expect(visa).toBeVisible();
  await expect(visa).toHaveText(/Visa\s*·{2,}\s*4242/);
  await expect(page.getByText('Predeterminado', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Alias: Personal')).toBeVisible();

  await agregarMetodo(page, 'Mastercard simulada · 5555', 'Trabajo');

  const mastercard = page.getByRole('heading', { name: /Mastercard/ });
  await expect(mastercard).toBeVisible();
  await expect(mastercard).toHaveText(/Mastercard\s*·{2,}\s*5555/);
  await expect(page.getByText('Predeterminado', { exact: true })).toHaveCount(1);

  await page.getByRole('button', { name: /Marcar Mastercard .*como predeterminado/ }).click();
  await expect(page.getByText('Método predeterminado actualizado.')).toBeVisible();
  await expect(page.getByText('Predeterminado', { exact: true })).toHaveCount(1);

  const tarjetaMastercard = page
    .locator('article')
    .filter({ has: page.getByRole('heading', { name: /Mastercard/ }) });
  await expect(tarjetaMastercard.getByText('Predeterminado', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /Editar alias de Visa/ }).click();
  const formularioAlias = page.getByRole('form', { name: /Editar alias de Visa/ });
  await formularioAlias.getByLabel('Alias', { exact: true }).fill('Personal actualizada');
  await formularioAlias.getByRole('button', { name: 'Guardar alias', exact: true }).click();
  await expect(page.getByText('Alias: Personal actualizada')).toBeVisible();

  await page.getByRole('button', { name: /Eliminar Mastercard/ }).click();
  await expect(page.getByText(/¿Eliminar Mastercard .*\?/)).toBeVisible();
  await page.getByRole('button', { name: 'Sí, eliminar', exact: true }).click();
  await expect(page.getByText('Método de pago eliminado.')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Mastercard/ })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Visa/ })).toBeVisible();

  await page.getByRole('tab', { name: 'Historial', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Historial', exact: true })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await expect(page.getByText('Todavía no tenés pagos')).toBeVisible({ timeout: 30_000 });
});
