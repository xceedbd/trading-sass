import { expect, test } from '@playwright/test';
import { FakeApi } from './fake-api';
import { demoAccount, FakeTrades, TICKET_SIGNAL_ID, TICKET_SYMBOL_ID } from './fake-trades';

const DEMO = 'cmaccount00000000000demo1';

test('a customer trades a signal from its page with the pre-filled ticket', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  api.trades.accounts = [
    demoAccount(DEMO),
    demoAccount('cmaccount0000000000000ro1', { accessType: 'READONLY', label: 'Investor view' }),
  ];
  await api.install(page);
  await page.goto('/signals/sig_1');

  await expect(page.getByRole('heading', { name: 'Trade this signal' })).toBeVisible();
  // Read-only accounts can't trade, so only the demo account is offered.
  await expect(page.getByLabel('Broker account').locator('option')).toHaveCount(1);
  await expect(page.getByLabel('Lot')).toHaveValue('0.04');
  await expect(page.getByLabel('Entry')).toHaveValue('2650.5');
  await expect(page.getByText('1.00% risk ≈ 10.00 USD with this lot')).toBeVisible();

  // The broker refuses: the error shows and the next try uses a fresh request id.
  api.trades.nextPlace = FakeTrades.rejected('The broker rejected the order: Not enough money');
  await page.getByRole('button', { name: 'Send buy order' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Not enough money' })).toBeVisible();

  await page.getByLabel('Lot').fill('0.02');
  await page.getByRole('button', { name: 'Send buy order' }).click();
  await expect(page.getByText(/Order sent: BUY 0.02 XAUUSD · pending/)).toBeVisible();

  expect(api.trades.placed).toHaveLength(2);
  const [first, second] = api.trades.placed as [Record<string, unknown>, Record<string, unknown>];
  expect(second).toMatchObject({
    brokerAccountId: DEMO,
    signalId: TICKET_SIGNAL_ID,
    symbolId: TICKET_SYMBOL_ID,
    direction: 'BUY',
    orderType: 'LIMIT',
    lot: '0.02',
    entry: '2650.5',
    stopLoss: '2648',
    takeProfit: '2658',
  });
  expect(second['idempotencyKey']).not.toBe(first['idempotencyKey']);
});

test('the ticket blocks a stop loss on the wrong side before sending', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  api.trades.accounts = [demoAccount(DEMO)];
  await api.install(page);
  await page.goto('/signals/sig_1');

  await page.getByLabel('Stop loss').fill('2660');
  await page.getByRole('button', { name: 'Send buy order' }).click();
  await expect(page.getByText('For a buy, stop loss must be below entry')).toBeVisible();
  expect(api.trades.placed).toHaveLength(0);
});

test('without a trading account the page explains how to trade', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  await api.install(page);
  await page.goto('/signals/sig_1');
  await expect(page.getByText('Connect an MT4/MT5 account with its master password')).toBeVisible();
});
