import { expect, test } from '@playwright/test';
import { GOOD_CODE } from './fake-accounts';
import { FakeApi } from './fake-api';
import { demoAccount } from './fake-trades';

test('a customer sets up two-factor, which unlocks the auto-trading switch', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  api.trades.accounts = [demoAccount('cmaccount00000000000demo1')];
  await api.install(page);

  // Without 2FA the accounts page points to the security page instead of asking for a code.
  await page.goto('/accounts');
  await page.getByRole('link', { name: 'set up two-factor authentication' }).click();
  await expect(page).toHaveURL(/\/settings\/security$/);

  const card = page.getByRole('region', { name: 'Two-factor authentication' });
  await expect(card).toContainText('Off');
  await card.getByRole('button', { name: 'Set up two-factor' }).click();
  await expect(card.getByAltText('QR code for your authenticator app')).toBeVisible();
  await expect(card.getByLabel('Setup key')).toHaveText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP');

  await card.getByLabel('Code from the app').fill('111111');
  await card.getByRole('button', { name: 'Turn on two-factor' }).click();
  await expect(card.getByRole('alert').filter({ hasText: 'not valid' })).toBeVisible();

  await card.getByLabel('Code from the app').fill(GOOD_CODE);
  await card.getByRole('button', { name: 'Turn on two-factor' }).click();
  await expect(card).toContainText('On');
  await expect(card.getByRole('button', { name: 'Turn off two-factor' })).toBeVisible();

  await page.getByRole('link', { name: 'Accounts' }).click();
  await expect(page.getByRole('button', { name: 'Turn on auto trading' })).toBeVisible();
});

test('turning two-factor off needs the password and a code', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER', twoFactorEnabled: true });
  await api.install(page);
  await page.goto('/settings/security');

  const card = page.getByRole('region', { name: 'Two-factor authentication' });
  await card.getByRole('button', { name: 'Turn off two-factor' }).click();
  await card.getByRole('button', { name: 'Turn off two-factor' }).click();
  await expect(card.getByText('Enter the 6-digit code')).toBeVisible();

  await card.getByLabel('Password').fill('correct-horse');
  await card.getByLabel('Code from the app').fill(GOOD_CODE);
  await card.getByRole('button', { name: 'Turn off two-factor' }).click();
  await expect(card.getByRole('button', { name: 'Set up two-factor' })).toBeVisible();
  expect(api.requests.find((r) => r.path === '/auth/2fa/disable')?.body).toEqual({
    code: GOOD_CODE,
    password: 'correct-horse',
  });
});

test('every page is served with the security headers (F-044)', async ({ page }) => {
  await new FakeApi().install(page);
  const res = await page.goto('/login');
  const headers = res?.headers() ?? {};
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['x-powered-by']).toBeUndefined();
});
