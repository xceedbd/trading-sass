import { expect, test } from '@playwright/test';
import { FakeApi } from './fake-api';

test('admins see the dashboard and failed jobs', async ({ page }) => {
  await new FakeApi({ signedInAs: 'ADMIN' }).install(page);
  await page.goto('/admin');

  await expect(page.getByTestId('stat-MRR')).toHaveText('$394.00');
  await expect(page.getByTestId('stat-Customers')).toHaveText('9');
  await expect(page.getByText('1 order failed or were rejected today.')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Pro' })).toBeVisible();

  await expect(page.getByTestId('system-status')).toHaveText('Failing');
  await expect(page.getByTestId('check-feed')).toContainText('No new candles for XAUUSD');

  await page.getByTestId('queue-execution').getByRole('button', { name: '1 failed' }).click();
  await expect(page.getByText('Broker timeout')).toBeVisible();
});

test('admins find a customer, suspend them and reactivate them', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'ADMIN' });
  await api.install(page);
  await page.goto('/admin/users');

  await expect(page.getByTestId('user-alice@example.com')).toBeVisible();
  // Admins can't suspend themselves.
  await expect(page.getByTestId('user-e2e@example.com').getByRole('button')).toHaveCount(0);

  await page.getByLabel('Email or name').fill('bob');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByTestId('user-alice@example.com')).toHaveCount(0);
  await expect(page.getByTestId('user-bob@example.com')).toBeVisible();
  expect(api.requests.some((r) => r.path === '/admin/users')).toBe(true);

  await page.getByLabel('Email or name').fill('alice');
  await page.getByRole('button', { name: 'Search' }).click();
  const row = page.getByTestId('user-alice@example.com');
  await row.getByRole('button', { name: 'Suspend' }).click();
  await expect(page.getByText(/turns auto trading off on all their accounts/)).toBeVisible();
  await page.getByRole('button', { name: 'Suspend user' }).click();
  await expect(page.getByText('Too small: expected string to have >=3 characters')).toBeVisible();
  await page.getByLabel('Reason').fill('Chargeback review');
  await page.getByRole('button', { name: 'Suspend user' }).click();
  await expect(row.getByText('suspended')).toBeVisible();
  expect(api.admin.statusChanges).toEqual([
    {
      id: 'cmuser00000000000000alice',
      body: { status: 'SUSPENDED', reason: 'Chargeback review' },
    },
  ]);

  await row.getByRole('button', { name: 'Reactivate' }).click();
  await page.getByLabel('Reason').fill('Resolved');
  await page.getByRole('button', { name: 'Reactivate user' }).click();
  await expect(row.getByText('active', { exact: true })).toBeVisible();
});

test('customers cannot open the admin dashboard', async ({ page }) => {
  await new FakeApi({ signedInAs: 'CUSTOMER' }).install(page);
  await page.goto('/admin/users');
  await expect(page.getByText('This page is for administrators only.')).toBeVisible();
});
