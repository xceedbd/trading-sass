import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiClientError, type ApiClientOptions } from '@/lib/api/api-client';
import { HealthApi } from '@/lib/api/health-api';

class ItemsApi extends ApiClient {
  constructor(options: ApiClientOptions) {
    super(options);
  }
  list(page: number) {
    return this.getPage<{ id: string }>('/items', { query: { page, skip: undefined } });
  }
  create(name: string) {
    return this.post<{ id: string; name: string }>('items', { name });
  }
  remove(id: string) {
    return this.delete<undefined>(`/items/${id}`);
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('ApiClient', () => {
  it('unwraps the success envelope and sends JSON with the bearer token', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      json(201, { success: true, data: { id: '1', name: 'Gold' } }),
    );
    const items = new ItemsApi({
      baseUrl: 'http://api.test/api/v1/',
      fetchFn,
      getAccessToken: () => 'tok',
    });
    await expect(items.create('Gold')).resolves.toEqual({ id: '1', name: 'Gold' });

    const [url, init] = fetchFn.mock.calls[0]!;
    expect((url as URL).toString()).toBe('http://api.test/api/v1/items');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect((init?.headers as Record<string, string>)['authorization']).toBe('Bearer tok');
    expect(init?.body).toBe('{"name":"Gold"}');
  });

  it('returns items and pagination meta', async () => {
    const meta = { page: 2, pageSize: 1, total: 5, totalPages: 5 };
    const fetchFn = vi.fn<typeof fetch>(async () =>
      json(200, { success: true, data: [{ id: 'a' }], meta }),
    );
    const page = await new ItemsApi({ baseUrl: 'http://api.test', fetchFn }).list(2);
    expect(page).toEqual({ items: [{ id: 'a' }], meta });
    expect((fetchFn.mock.calls[0]![0] as URL).toString()).toBe('http://api.test/items?page=2');
  });

  it('throws ApiClientError with the server error details', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      json(404, {
        success: false,
        error: { code: 'NOT_FOUND', message: 'Item x not found', requestId: 'r1' },
      }),
    );
    const error = await new ItemsApi({ baseUrl: 'http://api.test', fetchFn })
      .create('x')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiClientError);
    expect(error).toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
      message: 'Item x not found',
      requestId: 'r1',
    });
  });

  it('maps network failures and empty 204 responses', async () => {
    const offline = new ItemsApi({
      baseUrl: 'http://api.test',
      fetchFn: vi.fn<typeof fetch>().mockRejectedValue(new TypeError('x')),
    });
    await expect(offline.create('a')).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    const ok = new ItemsApi({
      baseUrl: 'http://api.test',
      fetchFn: vi.fn<typeof fetch>(async () => new Response(null, { status: 204 })),
    });
    await expect(ok.remove('1')).resolves.toBeUndefined();
  });

  it('flags 401 as unauthorized', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      json(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'x' } }),
    );
    const error = (await new HealthApi({ baseUrl: 'http://api.test', fetchFn })
      .getHealth()
      .catch((e: unknown) => e)) as ApiClientError;
    expect(error.isUnauthorized).toBe(true);
  });
});
