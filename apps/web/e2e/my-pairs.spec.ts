import { expect, test } from '@playwright/test';
import { FakeApi } from './fake-api';

test('customers choose pairs and styles within their plan limit', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER', activePlanMaxSymbols: 1 });
  await api.install(page);
  await page.goto('/symbols');

  await expect(page.getByTestId('pair-count')).toHaveText('0 of 1 pairs chosen');
  const gold = page.getByTestId('pair-XAUUSD');
  const pound = page.getByTestId('pair-GBPUSD');
  await gold.getByLabel('XAUUSD').check();
  await expect(page.getByTestId('pair-count')).toHaveText('1 of 1 pairs chosen');
  await expect(pound.getByLabel('GBPUSD')).toBeDisabled();

  await gold.getByLabel('Scalping').uncheck();
  await page.getByRole('button', { name: 'Save pairs' }).click();
  await expect(page.getByText('Saved. Signals follow your new selection.')).toBeVisible();
  expect(api.requests.find((r) => r.method === 'PUT' && r.path === '/me/symbols')?.body).toEqual({
    symbols: [{ symbolId: 'sym_xau', styles: ['DAY', 'SWING'] }],
  });
});

test('without a plan the page points to pricing', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  await api.install(page);
  await page.goto('/symbols');
  await expect(page.getByTestId('no-plan')).toBeVisible();
  await expect(page.getByRole('link', { name: 'See plans' })).toBeVisible();
});
