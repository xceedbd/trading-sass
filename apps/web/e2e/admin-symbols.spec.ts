import { expect, test } from '@playwright/test';
import { FakeApi } from './fake-api';

test('admins add a symbol, map it to a broker and hide it', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'ADMIN' });
  await api.install(page);
  await page.goto('/admin/symbols');

  await expect(page.getByTestId('symbol-XAUUSD')).toBeVisible();
  await page.getByRole('button', { name: 'Add symbol' }).click();
  await page.getByLabel('Name').fill('eurusd');
  await page.getByLabel('Description').fill('Euro vs US Dollar');
  await page.getByLabel('Feed symbol').fill('EURUSDm');
  await page.getByLabel('Pip size').fill('0.0001');
  await page.getByLabel('Contract size').fill('100000');
  await page.getByRole('button', { name: 'Add symbol' }).last().click();

  const row = page.getByTestId('symbol-EURUSD');
  await expect(row).toBeVisible();
  expect(
    api.requests.find((r) => r.method === 'POST' && r.path === '/symbols')?.body,
  ).toMatchObject({
    name: 'EURUSD',
    assetClass: 'FX',
    digits: 5,
    pipSize: '0.0001',
    contractSize: '100000',
    feedSymbol: 'EURUSDm',
  });

  await row.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Broker server').fill('Exness-MT5Real8');
  await page.getByLabel('Broker symbol').fill('EURUSDm');
  await page.getByRole('button', { name: 'Save broker name' }).click();
  await expect(page.getByText('Exness-MT5Real8')).toBeVisible();
  expect(api.requests.find((r) => r.method === 'PUT')?.body).toMatchObject({
    brokerServer: 'Exness-MT5Real8',
    brokerSymbol: 'EURUSDm',
    minLot: '0.01',
    lotStep: '0.01',
  });

  await row.getByRole('button', { name: 'Hide' }).click();
  await expect(row.getByText('Hidden')).toBeVisible();
});

test('customers cannot open the admin page', async ({ page }) => {
  await new FakeApi({ signedInAs: 'CUSTOMER' }).install(page);
  await page.goto('/admin/symbols');
  await expect(page.getByText('This page is for administrators only.')).toBeVisible();
});
