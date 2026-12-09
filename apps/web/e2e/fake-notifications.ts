type Reply = [number, unknown];

const ok = (data: unknown, status = 200): Reply => [status, { success: true, data }];

/** `/notifications/*` for the alert settings page (F-031b). */
export class FakeNotifications {
  preferences = {
    telegramEnabled: true,
    webPushEnabled: true,
    onNewSignal: true,
    onTradeOpened: true,
    onTradeClosed: true,
    onRiskHalt: true,
    onBilling: true,
    quietHours: null as { from: string; to: string; timezone: string } | null,
  };
  private telegramLinked = false;
  private readonly endpoints = new Set<string>();

  constructor(private readonly pushPublicKey: string | null) {}

  respond(method: string, path: string, body: unknown): Reply | null {
    if (!path.startsWith('/notifications')) return null;
    const sub = path.slice('/notifications'.length);
    if (sub === '/settings' && method === 'GET') {
      return ok({
        preferences: this.preferences,
        telegram: { available: true, linked: this.telegramLinked },
        push: { publicKey: this.pushPublicKey, subscriptions: this.endpoints.size },
      });
    }
    if (sub === '/preferences' && method === 'PUT') {
      this.preferences = body as typeof this.preferences;
      return ok(this.preferences);
    }
    if (sub === '/telegram/link' && method === 'POST') {
      return ok(
        { url: 'https://t.me/e2e_bot?start=tok', expiresAt: '2026-12-09T12:15:00.000Z' },
        201,
      );
    }
    if (sub === '/telegram' && method === 'DELETE') {
      this.telegramLinked = false;
      return ok(null);
    }
    if (sub === '/push/subscriptions') {
      const { endpoint } = body as { endpoint: string };
      if (method === 'POST') this.endpoints.add(endpoint);
      if (method === 'DELETE') this.endpoints.delete(endpoint);
      return ok(null);
    }
    if (sub === '' && method === 'GET') return ok([]);
    return null;
  }
}
