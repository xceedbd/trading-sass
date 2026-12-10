import { expect, test } from '@playwright/test';
import { DONE_RUN_ID } from './fake-engine';
import { FakeApi } from './fake-api';

test('admins save a stricter engine version and make it live', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'ADMIN' });
  await api.install(page);
  await page.goto('/admin/engine');

  const v1 = page.getByTestId('version-1');
  await expect(v1.getByText('Active')).toBeVisible();
  await v1.getByRole('button', { name: 'Copy to new version' }).click();

  const editor = page.getByLabel('Settings (JSON)');
  await editor.fill('{ not json');
  await page.getByRole('button', { name: 'Save as new version' }).click();
  await expect(page.getByText('Settings must be a valid JSON object')).toBeVisible();

  await editor.fill(JSON.stringify({ signal: { minRiskReward: 2 } }));
  await page.getByRole('button', { name: 'Save as new version' }).click();
  await expect(page.getByText(/minRiskReward too small/)).toBeVisible();

  await editor.fill(JSON.stringify({ signal: { minConfluences: 4 } }));
  await page.getByLabel('Notes').fill('Four confluences');
  await page.getByRole('button', { name: 'Save as new version' }).click();
  const v2 = page.getByTestId('version-2');
  await expect(v2.getByText('Four confluences')).toBeVisible();
  expect(api.engine.saved.at(-1)).toEqual({
    style: 'DAY',
    params: { signal: { minConfluences: 4 } },
    notes: 'Four confluences',
  });

  await v2.getByRole('button', { name: 'Activate' }).click();
  await v2.getByRole('button', { name: 'Confirm: make live' }).click();
  await expect(v2.getByText('Active')).toBeVisible();
  await expect(v1.getByText('Active')).toHaveCount(0);
});

test('admins start a backtest and read a finished run', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'ADMIN' });
  await api.install(page);
  await page.goto('/admin/backtests');

  await expect(page.getByTestId(`run-${DONE_RUN_ID}`)).toContainText('+6.00R');
  await page.getByRole('button', { name: 'New backtest' }).click();
  await page.getByRole('button', { name: 'Start backtest' }).click();
  await expect(page.getByText('Pick at least one symbol')).toBeVisible();

  await page.getByLabel('XAUUSD').check();
  await page.getByLabel('From').fill('2026-03-01');
  await page.getByLabel('To').fill('2026-06-01');
  await page.getByLabel('Spread (points)').fill('20');
  await page.getByRole('button', { name: 'Start backtest' }).click();
  await expect(page.getByText('queued')).toBeVisible();
  expect(api.engine.started[0]).toEqual({
    style: 'DAY',
    symbolIds: ['sym_xau'],
    from: '2026-03-01T00:00:00.000Z',
    to: '2026-06-01T00:00:00.000Z',
    spreadPoints: 20,
    commissionPoints: 0,
    lookbackBars: 300,
  });

  await page.getByTestId(`run-${DONE_RUN_ID}`).getByRole('link', { name: 'Details' }).click();
  await expect(page.getByTestId('metric-Total')).toHaveText('+6.00R');
  await expect(page.getByTestId('metric-Win rate')).toHaveText('50.0%');
  await expect(page.getByRole('cell', { name: '3.00R' })).toBeVisible();
});
