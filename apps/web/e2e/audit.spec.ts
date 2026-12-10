import { expect, test } from '@playwright/test';
import { FakeApi } from './fake-api';

test('admins read and filter the audit log', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'ADMIN' });
  await api.install(page);
  await page.goto('/admin/audit');

  const kill = page.getByTestId('audit-cmaudit0000000000000000001');
  await expect(kill).toContainText('Kill switch on');
  await expect(kill).toContainText('203.0.113.7');
  await kill.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByText('"reason": "Broker outage"')).toBeVisible();

  await page.getByLabel('Action').selectOption('LOGIN');
  await expect(kill).toHaveCount(0);
  await expect(page.getByTestId('audit-cmaudit0000000000000000002')).toContainText(
    'alice@example.com',
  );

  await page.getByLabel('Who').fill('alice');
  await page.getByRole('button', { name: 'Filter' }).click();
  await expect
    .poll(() => api.admin.auditQueries.at(-1))
    .toMatchObject({ action: 'LOGIN', actor: 'alice' });
});

test('customers cannot open the audit log', async ({ page }) => {
  await new FakeApi({ signedInAs: 'CUSTOMER' }).install(page);
  await page.goto('/admin/audit');
  await expect(page.getByText('This page is for administrators only.')).toBeVisible();
});
