import { expect, test, type Page } from '@playwright/test';
import { FakeApi } from './fake-api';

/** A valid-looking VAPID public key (65 bytes, URL-safe base64). */
const VAPID_KEY = `B${'A'.repeat(86)}`;

/**
 * Headless Chromium has no push service, so the browser's PushManager is
 * replaced with an in-page fake; the service worker itself registers for real.
 */
async function fakePushManager(page: Page): Promise<void> {
  await page.addInitScript(() => {
    let current: PushSubscription | null = null;
    Object.defineProperty(Notification, 'permission', { get: () => 'default' });
    Notification.requestPermission = () => Promise.resolve('granted');
    PushManager.prototype.getSubscription = () => Promise.resolve(current);
    PushManager.prototype.subscribe = () => {
      const json = {
        endpoint: 'https://push.example/sub/e2e',
        expirationTime: null,
        keys: { p256dh: 'p256dh-e2e', auth: 'auth-e2e' },
      };
      current = {
        endpoint: json.endpoint,
        toJSON: () => json,
        unsubscribe: () => {
          current = null;
          return Promise.resolve(true);
        },
      } as unknown as PushSubscription;
      return Promise.resolve(current);
    };
  });
}

test('customers save alert preferences with quiet hours', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  await api.install(page);
  await page.goto('/settings/alerts');

  await page.getByLabel('Trade closed').uncheck();
  await page.getByLabel(/Mute Telegram and browser alerts/).check();
  await page.getByLabel('Time zone').fill('Mars/Olympus');
  await page.getByRole('button', { name: 'Save alert settings' }).click();
  await expect(page.getByText('Unknown time zone')).toBeVisible();

  await page.getByLabel('Time zone').fill('Asia/Dhaka');
  await page.getByLabel('From').fill('23:00');
  await page.getByRole('button', { name: 'Save alert settings' }).click();
  await expect(page.getByText('Alert settings saved.')).toBeVisible();
  const saved = api.requests.find(
    (r) => r.method === 'PUT' && r.path === '/notifications/preferences',
  );
  expect(saved?.body).toMatchObject({
    onTradeClosed: false,
    onNewSignal: true,
    quietHours: { from: '23:00', to: '07:00', timezone: 'Asia/Dhaka' },
  });
});

test('connect Telegram shows the one-time bot link', async ({ page }) => {
  const api = new FakeApi({ signedInAs: 'CUSTOMER' });
  await api.install(page);
  await page.goto('/settings/alerts');
  await page.getByRole('button', { name: 'Connect Telegram' }).click();
  await expect(page.getByRole('link', { name: 'Open Telegram and press Start' })).toHaveAttribute(
    'href',
    'https://t.me/e2e_bot?start=tok',
  );
});

test('turning on browser notifications posts the subscription', async ({ page }) => {
  await fakePushManager(page);
  const api = new FakeApi({ signedInAs: 'CUSTOMER', pushPublicKey: VAPID_KEY });
  await api.install(page);
  await page.goto('/settings/alerts');

  const card = page.getByTestId('push-card');
  await card.getByRole('button', { name: 'Turn on in this browser' }).click();
  await expect(card.getByText('On in this browser')).toBeVisible();
  await expect(card.getByTestId('push-device-count')).toHaveText('Alerts go to 1 browser.');
  expect(
    api.requests.find((r) => r.method === 'POST' && r.path === '/notifications/push/subscriptions')
      ?.body,
  ).toEqual({
    endpoint: 'https://push.example/sub/e2e',
    keys: { p256dh: 'p256dh-e2e', auth: 'auth-e2e' },
  });

  await card.getByRole('button', { name: 'Turn off in this browser' }).click();
  await expect(card.getByText('Off in this browser')).toBeVisible();
  expect(
    api.requests.find(
      (r) => r.method === 'DELETE' && r.path === '/notifications/push/subscriptions',
    )?.body,
  ).toEqual({ endpoint: 'https://push.example/sub/e2e' });
});
