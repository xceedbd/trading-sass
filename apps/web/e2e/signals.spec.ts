import { expect, test } from '@playwright/test';
import { FakeApi } from './fake-api';
import { sampleSignal } from './fake-signals';

test('a new signal appears live on the signals page', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  await api.install(page);
  await page.goto('/signals');

  await expect(page.getByTestId('signal-stats')).toContainText('75.0%');
  await expect(page.getByTestId('signal-sig_1')).toBeVisible();
  await expect.poll(() => api.signals.liveTokens).toEqual(['e2e-token']);

  api.signals.push(
    sampleSignal('sig_live', {
      symbol: 'GBPUSD',
      digits: 5,
      direction: 'SELL',
      entry: '1.27050',
      stopLoss: '1.27300',
      takeProfitFinal: '1.26300',
    }),
  );
  const fresh = page.getByTestId('signal-sig_live');
  await expect(fresh).toContainText('GBPUSD');
  await expect(fresh).toContainText('New');
  await expect(page.getByTestId('signal-list').locator('li').first()).toHaveAttribute(
    'data-testid',
    'signal-sig_live',
  );
});

test('the signal page shows the chart, levels and the AI explanation', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  await api.install(page);
  await page.goto('/signals');
  await page.getByTestId('signal-sig_1').click();

  await expect(page).toHaveURL(/\/signals\/sig_1$/);
  await expect(page.getByRole('heading', { name: 'XAUUSD BUY' })).toBeVisible();
  await expect(page.getByTestId('signal-chart').locator('canvas').first()).toBeVisible();
  await expect(page.getByTestId('signal-levels')).toContainText('2650.100 – 2651.250');
  await expect(page.getByText('Asian low swept')).toBeVisible();
  await expect(page.getByTestId('signal-explanation')).toContainText('broke structure');
});
