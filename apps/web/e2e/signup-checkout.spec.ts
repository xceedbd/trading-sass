import { expect, test } from '@playwright/test';
import { FakeApi } from './fake-api';

test('signup → checkout → invoice page', async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);

  await page.goto('/pricing');
  await page.getByRole('link', { name: 'Choose Starter' }).click();
  await expect(page).toHaveURL(/\/register\?next=%2Fcheckout%2FSTARTER$/);

  await page.getByLabel('Email').fill('new.trader@example.com');
  await page.getByLabel('Password').fill('Str0ng-passphrase');
  await page.getByLabel('Country').fill('bd');
  await page.getByLabel('I accept the Terms of Service').check();
  await page.getByLabel(/Risk Disclosure/).check();
  await page.getByLabel('I accept the Privacy Policy').check();
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL(/\/checkout\/STARTER$/);
  await expect(page.getByRole('heading', { name: 'Starter plan' })).toBeVisible();
  await expect(page.getByText('Please confirm your email address')).toBeVisible();
  await page.getByLabel('Pay with').selectOption('usdtbsc');
  await page.getByRole('button', { name: 'Continue to payment' }).click();

  await expect(page).toHaveURL(/\/billing\/invoices\/inv_e2e_1$/);
  const invoice = page.getByTestId('invoice');
  await expect(invoice.getByText('$49.00')).toBeVisible();
  await expect(invoice.getByText('Waiting for payment')).toBeVisible();
  await expect(invoice.getByText('USDT on BNB Smart Chain (BEP-20)')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pay now with USDT' })).toHaveAttribute(
    'href',
    'https://pay.example/inv_e2e_1',
  );

  const register = api.requests.find((r) => r.path === '/auth/register');
  expect(register?.body).toMatchObject({
    email: 'new.trader@example.com',
    country: 'BD',
    acceptTerms: true,
    acceptRiskDisclosure: true,
    acceptPrivacyPolicy: true,
  });
  const checkout = api.requests.find((r) => r.path === '/billing/checkout');
  expect(checkout?.body).toEqual({ planCode: 'STARTER', payCurrency: 'usdtbsc' });
});

test('the sign-up form explains what is missing', async ({ page }) => {
  await new FakeApi().install(page);
  await page.goto('/register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('You must accept the Terms of Service')).toBeVisible();
  await expect(page.getByText('Use a 2-letter ISO country code')).toBeVisible();
});

test('signed-out visitors are sent to sign in and back', async ({ page }) => {
  await new FakeApi().install(page);
  await page.goto('/billing');
  await expect(page).toHaveURL(/\/login\?next=%2Fbilling$/);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('checkout shows a clear message while payments are switched off', async ({ page }) => {
  const api = new FakeApi({ paymentsUnavailable: true });
  await api.install(page);
  await page.goto('/register?next=/checkout/STARTER');
  await page.getByLabel('Email').fill('later@example.com');
  await page.getByLabel('Password').fill('Str0ng-passphrase');
  await page.getByLabel('Country').fill('GB');
  await page.getByLabel('I accept the Terms of Service').check();
  await page.getByLabel(/Risk Disclosure/).check();
  await page.getByLabel('I accept the Privacy Policy').check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Continue to payment' }).click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Payments are not available yet' }),
  ).toBeVisible();
});
