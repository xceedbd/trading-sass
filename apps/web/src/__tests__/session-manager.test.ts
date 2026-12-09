import type { AuthSession } from '@app/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiClientError, type ApiClientOptions } from '@/lib/api/api-client';
import { AuthApi } from '@/lib/api/auth-api';
import { SessionManager } from '@/lib/auth/session-manager';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const sessionBody = (token: string): AuthSession => ({
  accessToken: token,
  expiresIn: 900,
  user: {
    id: 'u1',
    email: 'a@example.com',
    name: null,
    role: 'CUSTOMER',
    status: 'PENDING_VERIFICATION',
    emailVerified: false,
    twoFactorEnabled: false,
  },
});

class MeApi extends ApiClient {
  constructor(options: ApiClientOptions) {
    super(options);
  }
  me() {
    return this.get<{ ok: boolean }>('/me');
  }
}

/** A fake API: /auth/refresh answers with `refresh`, /me needs the token "fresh". */
/** ApiClient always passes a URL object. */
const urlOf = (input: unknown): string => (input as URL).href;

const setup = (refresh: () => Response) => {
  const fetchFn = vi.fn<typeof fetch>(async (input, init) => {
    const url = urlOf(input);
    if (url.endsWith('/auth/login')) return json(200, { success: true, data: sessionBody('t1') });
    if (url.endsWith('/auth/refresh')) return refresh();
    if (url.endsWith('/auth/logout')) return new Response(null, { status: 204 });
    const auth = (init?.headers as Record<string, string>)['authorization'];
    return auth === 'Bearer fresh'
      ? json(200, { success: true, data: { ok: true } })
      : json(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'Sign in' } });
  });
  const session = new SessionManager();
  const options: ApiClientOptions = {
    baseUrl: 'http://api.test/api/v1',
    fetchFn,
    getAccessToken: () => session.accessToken,
    refreshSession: () => session.refresh(),
  };
  session.attach(new AuthApi(options));
  return { session, fetchFn, me: new MeApi(options) };
};

describe('SessionManager', () => {
  it('signs in, keeps the token in memory and notifies listeners', async () => {
    const { session } = setup(() => json(401, {}));
    const seen: string[] = [];
    session.subscribe(() => seen.push(session.getSnapshot().status));
    expect(session.getSnapshot()).toEqual({ status: 'loading' });
    await session.login({ email: 'a@example.com', password: 'x' });
    expect(session.accessToken).toBe('t1');
    expect(seen).toEqual(['signed-in']);
    await session.logout();
    expect(session.accessToken).toBeNull();
    expect(session.getSnapshot()).toEqual({ status: 'signed-out' });
  });

  it('restore() without a valid refresh cookie ends signed out', async () => {
    const { session } = setup(() =>
      json(401, { success: false, error: { code: 'INVALID_TOKEN', message: 'No session' } }),
    );
    await session.restore();
    expect(session.getSnapshot()).toEqual({ status: 'signed-out' });
  });

  it('a 401 triggers one shared refresh, then the request is retried', async () => {
    const { session, fetchFn, me } = setup(() =>
      json(200, { success: true, data: sessionBody('fresh') }),
    );
    await session.login({ email: 'a@example.com', password: 'x' });
    const results = await Promise.all([me.me(), me.me()]);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    const refreshCalls = fetchFn.mock.calls.filter(([u]) => urlOf(u).endsWith('/auth/refresh'));
    expect(refreshCalls).toHaveLength(1);
    expect(session.accessToken).toBe('fresh');
  });

  it('when the refresh fails the original 401 is thrown and the user is signed out', async () => {
    const { session, me } = setup(() =>
      json(401, { success: false, error: { code: 'INVALID_TOKEN', message: 'Expired' } }),
    );
    await session.login({ email: 'a@example.com', password: 'x' });
    const error = await me.me().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiClientError);
    expect((error as ApiClientError).status).toBe(401);
    expect(session.getSnapshot().status).toBe('signed-out');
  });

  it('auth endpoints never trigger a refresh', async () => {
    const { session, fetchFn } = setup(() => json(200, {}));
    fetchFn.mockImplementationOnce(async () =>
      json(401, { success: false, error: { code: 'INVALID_CREDENTIALS', message: 'Wrong' } }),
    );
    await expect(session.login({ email: 'a@example.com', password: 'bad' })).rejects.toThrow(
      'Wrong',
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
