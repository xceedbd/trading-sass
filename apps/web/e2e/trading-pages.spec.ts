import { expect, test } from '@playwright/test';
import { GOOD_CODE, tradeRow } from './fake-accounts';
import { FakeApi } from './fake-api';
import { demoAccount } from './fake-trades';

const DEMO = 'cmaccount00000000000demo1';

test('a customer connects an MT5 account, retrying while the broker is detected', async ({
  page,
}) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  api.accounts.nextConnect = ['pending', 'created'];
  await api.install(page);
  await page.goto('/accounts');

  await expect(page.getByText('No broker account yet')).toBeVisible();
  await page.getByLabel('Server').fill('Exness-MT5Trial8');
  await page.getByLabel('Account number').fill('87654321');
  await page.getByLabel('Password').fill('s3cret-pass');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('The broker is still being detected')).toBeVisible();

  // Same details again (the form keeps them for the retry).
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByText('Account 87654321 connected')).toBeVisible();
  await expect(page.getByLabel('Password')).toHaveValue('');
  await expect(page.getByRole('region', { name: 'MT5 87654321' })).toContainText('Starting');
  expect(api.accounts.connects).toEqual([
    { platform: 'MT5', server: 'Exness-MT5Trial8', login: '87654321', password: 's3cret-pass' },
    { platform: 'MT5', server: 'Exness-MT5Trial8', login: '87654321', password: 's3cret-pass' },
  ]);
});

test('auto trading needs the risk terms and a valid 2FA code, and turns off in one click', async ({
  page,
}) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER', twoFactorEnabled: true });
  api.trades.accounts = [demoAccount(DEMO)];
  await api.install(page);
  await page.goto('/accounts');

  const card = page.getByRole('region', { name: 'Exness demo' });
  await expect(card).toContainText('Connected');
  await card.getByRole('button', { name: 'Turn on auto trading' }).click();
  await card.getByLabel('Two-factor code').fill('000000');
  await card.getByRole('button', { name: 'Start auto trading' }).click();
  await expect(card.getByText('Accept the auto-trading risk terms')).toBeVisible();

  await card.getByLabel(/I understand trading is risky/).check();
  await card.getByRole('button', { name: 'Start auto trading' }).click();
  await expect(
    card.getByRole('alert').filter({ hasText: 'two-factor code is not valid' }),
  ).toBeVisible();

  await card.getByLabel('Two-factor code').fill(GOOD_CODE);
  await card.getByRole('button', { name: 'Start auto trading' }).click();
  await expect(card.getByText('Auto trading is on')).toBeVisible();
  const turnOn = api.requests.filter((r) => r.path === `/broker-accounts/${DEMO}/auto-trading`);
  expect(turnOn.at(-1)?.body).toEqual({ enabled: true, code: GOOD_CODE, acceptRisk: true });

  await card.getByRole('button', { name: 'Turn off auto trading' }).click();
  await expect(card.getByRole('button', { name: 'Turn on auto trading' })).toBeVisible();
});

test('removing an account asks once more first', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  api.trades.accounts = [demoAccount(DEMO)];
  await api.install(page);
  await page.goto('/accounts');

  await page.getByRole('button', { name: 'Remove account' }).click();
  await page.getByRole('button', { name: 'Keep it' }).click();
  expect(api.requests.some((r) => r.method === 'DELETE')).toBe(false);

  await page.getByRole('button', { name: 'Remove account' }).click();
  await page.getByRole('button', { name: 'Yes, remove Exness demo' }).click();
  await expect(page.getByText('No broker account yet')).toBeVisible();
});

test('risk settings show today and save validated limits', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  api.accounts.risk.today = {
    tradingDay: '2026-12-09',
    startingBalance: '1000.00',
    realizedPnl: '-35.00',
    lossLimit: '30.00',
    halted: true,
    haltReason: 'Daily loss limit of 3.00% reached',
    resumesAt: '2026-12-10T00:00:00.000Z',
  };
  await api.install(page);
  await page.goto('/risk');

  const today = page.getByRole('region', { name: 'Today' });
  await expect(today).toContainText('Auto trading stopped for today');
  await expect(today).toContainText('-35.00');

  await page.getByLabel('Risk per trade (%)').fill('25');
  await page.getByRole('button', { name: 'Save risk settings' }).click();
  await expect(page.getByText('Risk per trade must be between 0.1% and 10%')).toBeVisible();

  await page.getByLabel('Risk per trade (%)').fill('0.5');
  await page.getByLabel('Max open trades').fill('2');
  await page.getByLabel('Day trading').check();
  await page.getByLabel('Swing trading').check();
  await page.getByRole('button', { name: 'Save risk settings' }).click();
  await expect(page.getByText('Risk settings saved.')).toBeVisible();
  const saved = api.requests.find((r) => r.path === '/risk/settings');
  expect(saved?.body).toEqual({
    riskPercent: '0.5',
    dailyLossLimitPct: '3.00',
    maxOpenTrades: 2,
    autoTradeStyles: ['DAY', 'SWING'],
    maxSpreadPoints: null,
  });
});

test('trades are split into open and history with exact results', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  api.trades.accounts = [demoAccount(DEMO)];
  api.accounts.trades = [
    tradeRow('cmtrade00000000000000001', {
      status: 'PARTIALLY_CLOSED',
      lot: '0.04',
      remainingLot: '0.02',
      stopLoss: '2650.75',
      breakevenAt: '2026-12-09T11:00:00.000Z',
    }),
    tradeRow('cmtrade00000000000000002', {
      status: 'CLOSED',
      source: 'MANUAL',
      direction: 'SELL',
      profit: '-34.00',
      commission: '-1.00',
      swap: '0.00',
      closePrice: '2652.5',
      closedAt: '2026-12-09T12:00:00.000Z',
    }),
  ];
  await api.install(page);
  await page.goto('/trades');

  const open = page.getByRole('region', { name: 'Open and pending' });
  await expect(open).toContainText('Half closed at 1:2');
  await expect(open).toContainText('0.02 of 0.04');
  await expect(open).toContainText('Stop at break-even');
  await expect(open).toContainText('Exness demo');

  const history = page.getByRole('region', { name: 'History' });
  await expect(history).toContainText('Closed');
  await expect(history).toContainText('-35.00');
  await expect(history).toContainText('closed 2652.5');
});
