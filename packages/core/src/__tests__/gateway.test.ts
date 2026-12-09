import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  AppError,
  BaseGateway,
  CircuitBreaker,
  ExternalServiceError,
  FixedClock,
  LoggerFactory,
  type GatewayOptions,
} from '../index.js';

type FetchFn = typeof fetch;

class TestGateway extends BaseGateway {
  constructor(fetchFn: FetchFn, extra: Partial<GatewayOptions> = {}) {
    super(LoggerFactory.silent(), {
      name: 'TestApi',
      baseUrl: 'https://api.example.com/v1/',
      retries: 2,
      fetchFn,
      sleepFn: () => Promise.resolve(),
      ...extra,
    });
  }
  getPrice() {
    return this.request('GET', '/price', {
      query: { symbol: 'XAUUSD', skip: undefined },
      schema: z.object({ bid: z.number() }),
    });
  }
  placeOrder() {
    return this.request('POST', 'orders', { body: { lot: 0.1 } });
  }
  get state() {
    return this.circuitState;
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('BaseGateway', () => {
  it('builds the URL, sends headers and validates the response', async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json(200, { bid: 2650.5 }));
    await expect(new TestGateway(fetchFn).getPrice()).resolves.toEqual({ bid: 2650.5 });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('https://api.example.com/v1/price?symbol=XAUUSD');
    expect((init?.headers as Record<string, string>)['accept']).toBe('application/json');
  });

  it('retries GET on 5xx then succeeds', async () => {
    const fetchFn = vi
      .fn<FetchFn>()
      .mockResolvedValueOnce(json(503, {}))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(json(200, { bid: 1 }));
    await expect(new TestGateway(fetchFn).getPrice()).resolves.toEqual({ bid: 1 });
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('never retries POST by default (no duplicate orders)', async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json(500, {}));
    await expect(new TestGateway(fetchFn).placeOrder()).rejects.toBeInstanceOf(
      ExternalServiceError,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('does not retry 4xx and reports upstream status', async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json(404, {}));
    const error = await new TestGateway(fetchFn).getPrice().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExternalServiceError);
    expect((error as ExternalServiceError).upstreamStatus).toBe(404);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rejects unexpected response shapes', async () => {
    const fetchFn = vi.fn<FetchFn>(async () => json(200, { bid: 'oops' }));
    await expect(new TestGateway(fetchFn).getPrice()).rejects.toThrow(/unexpected response shape/);
  });

  it('opens the circuit after repeated failures and recovers after the timeout', async () => {
    const clock = new FixedClock();
    const fetchFn = vi.fn<FetchFn>(async () => json(500, {}));
    const gw = new TestGateway(fetchFn, {
      retries: 0,
      clock,
      circuitBreaker: { failureThreshold: 2, resetTimeoutMs: 1000 },
    });
    await expect(gw.getPrice()).rejects.toThrow();
    await expect(gw.getPrice()).rejects.toThrow();
    expect(gw.state).toBe('OPEN');
    await expect(gw.getPrice()).rejects.toThrow(/circuit open/);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    clock.advance(1000);
    fetchFn.mockResolvedValueOnce(json(200, { bid: 2 }));
    await expect(gw.getPrice()).resolves.toEqual({ bid: 2 });
    expect(gw.state).toBe('CLOSED');
  });
});

class MappingGateway extends BaseGateway {
  constructor(fetchFn: FetchFn) {
    super(LoggerFactory.silent(), {
      name: 'MappingApi',
      baseUrl: 'https://api.example.com',
      fetchFn,
      sleepFn: () => Promise.resolve(),
      circuitBreaker: { failureThreshold: 1, resetTimeoutMs: 60_000 },
    });
  }
  protected override mapErrorResponse(status: number, body: unknown): AppError | undefined {
    const code = (body as { details?: string } | undefined)?.details;
    return status === 400 && code === 'E_AUTH'
      ? new AppError('Wrong password', 400, { code: 'BROKER_AUTH_FAILED' })
      : undefined;
  }
  create() {
    return this.requestResponse('POST', '/accounts', { body: {} });
  }
  get state() {
    return this.circuitState;
  }
}

describe('BaseGateway error mapping and raw responses', () => {
  it('maps a 4xx body to a domain error without opening the circuit', async () => {
    const gateway = new MappingGateway(async () => json(400, { details: 'E_AUTH' }));
    await expect(gateway.create()).rejects.toMatchObject({ code: 'BROKER_AUTH_FAILED' });
    expect(gateway.state).toBe('CLOSED');
  });

  it('falls back to ExternalServiceError for unmapped or non-JSON bodies', async () => {
    const gateway = new MappingGateway(async () => new Response('nope', { status: 403 }));
    const error = await gateway.create().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ExternalServiceError);
    expect((error as ExternalServiceError).upstreamStatus).toBe(403);
  });

  it('requestResponse exposes the status and headers (e.g. 202 + Retry-After)', async () => {
    const gateway = new MappingGateway(
      async () =>
        new Response(JSON.stringify({ message: 'retry later' }), {
          status: 202,
          headers: { 'retry-after': '60' },
        }),
    );
    const res = await gateway.create();
    expect(res.status).toBe(202);
    expect(res.headers.get('retry-after')).toBe('60');
    expect(res.data).toEqual({ message: 'retry later' });
  });
});

describe('CircuitBreaker', () => {
  it('re-opens if the half-open trial fails', () => {
    const clock = new FixedClock();
    const cb = new CircuitBreaker({ failureThreshold: 1, resetTimeoutMs: 100 }, clock);
    cb.recordFailure();
    expect(cb.canRequest()).toBe(false);
    clock.advance(100);
    expect(cb.canRequest()).toBe(true);
    cb.recordFailure();
    expect(cb.currentState).toBe('OPEN');
  });
});
