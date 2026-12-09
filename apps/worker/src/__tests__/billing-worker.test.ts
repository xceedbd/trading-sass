import type { SweepResult } from '@app/billing';
import { FixedClock, LoggerFactory, QUEUE_NAMES } from '@app/core';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../config/worker-env.js';
import { BillingWiring } from '../jobs/billing/billing-wiring.js';
import { BillingWorker, type ISubscriptionSweeper } from '../jobs/billing/billing.worker.js';
import { createWorkers } from '../jobs/index.js';

class FakeSweeper implements ISubscriptionSweeper {
  readonly calls: Date[] = [];
  sweep(now: Date): Promise<SweepResult> {
    this.calls.push(now);
    return Promise.resolve({ toGrace: 1, expired: 2, renewalInvoices: 3, renewalErrors: 0 });
  }
}

const job = (data: unknown) => ({ id: '1', name: 'sweep', data, attemptsMade: 0 });
const logger = LoggerFactory.silent();

describe('BillingWorker', () => {
  it('runs the sweep at the clock time and returns its counts', async () => {
    const sweeper = new FakeSweeper();
    const clock = new FixedClock('2026-12-09T12:00:00.000Z');
    const worker = new BillingWorker(logger, clock, sweeper);
    expect(worker.queueName).toBe(QUEUE_NAMES.BILLING);
    await expect(worker.handle(job({}))).resolves.toEqual({
      toGrace: 1,
      expired: 2,
      renewalInvoices: 3,
      renewalErrors: 0,
    });
    expect(sweeper.calls[0]?.toISOString()).toBe('2026-12-09T12:00:00.000Z');
  });

  it('is only created when the database (sweeper) is available', () => {
    const base = { logger, clock: new FixedClock(), redis: null as unknown as Redis };
    expect(createWorkers(base).map((w) => w.queueName)).not.toContain(QUEUE_NAMES.BILLING);
    const withBilling = createWorkers({ ...base, billingSweeper: new FakeSweeper() });
    expect(withBilling.map((w) => w.queueName)).toContain(QUEUE_NAMES.BILLING);
  });
});

describe('billing config', () => {
  const env = { REDIS_URL: 'redis://localhost:6379' };

  it('defaults: no database, no payments, sandbox on, 10 minute sweep', () => {
    const config = loadWorkerConfig(env);
    expect(config.get('DATABASE_URL')).toBeUndefined();
    expect(config.get('BILLING_SWEEP_INTERVAL_MS')).toBe(600_000);
    expect(config.get('NOWPAYMENTS_SANDBOX')).toBe(true);
    expect(BillingWiring.gateway(config, logger)).toBeNull();
  });

  it('builds the NOWPayments gateway only when both keys are set', () => {
    const half = loadWorkerConfig({ ...env, NOWPAYMENTS_API_KEY: 'k' });
    expect(BillingWiring.gateway(half, logger)).toBeNull();
    const full = loadWorkerConfig({
      ...env,
      NOWPAYMENTS_API_KEY: 'k',
      NOWPAYMENTS_IPN_SECRET: 's',
    });
    expect(BillingWiring.gateway(full, logger)?.provider).toBe('NOWPAYMENTS');
  });

  it('rejects a non-MySQL database URL', () => {
    expect(() => loadWorkerConfig({ ...env, DATABASE_URL: 'postgres://x' })).toThrow();
  });
});
