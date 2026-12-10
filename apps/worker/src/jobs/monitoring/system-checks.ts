import { MarketHours, type MonitorCheck, type QueueCounts } from '@app/core';

export interface MonitorThresholds {
  /** Oldest waiting job older than this ⇒ fail. */
  queueLagMs: number;
  /** Newest M1 candle older than this while the market is open ⇒ fail. */
  feedStaleMs: number;
  /** This many failed/rejected orders in the window ⇒ fail. */
  failedOrders: number;
  failedOrdersWindowMs: number;
  /** Heartbeat older than this ⇒ fail. */
  heartbeatStaleMs: number;
}

const minutes = (ms: number): string => `${String(Math.round(ms / 60_000))} min`;

/** Pure rules turning measurements into checks (F-043). */
export class SystemChecks {
  constructor(private readonly t: MonitorThresholds) {}

  heartbeat(last: Date | null, now: Date): MonitorCheck {
    if (last === null) {
      return {
        name: 'worker-heartbeat',
        status: 'fail',
        message: 'No worker heartbeat',
        value: null,
      };
    }
    const age = now.getTime() - last.getTime();
    return age > this.t.heartbeatStaleMs
      ? {
          name: 'worker-heartbeat',
          status: 'fail',
          message: `Last worker heartbeat ${minutes(age)} ago`,
          value: age,
        }
      : { name: 'worker-heartbeat', status: 'ok', message: 'Worker is alive', value: age };
  }

  /** One check per queue that has waiting jobs; quiet queues are ok. */
  queues(counts: QueueCounts[]): MonitorCheck[] {
    return counts.map((q) => {
      const name = `queue-lag:${q.queue}`;
      const age = q.oldestWaitingMs;
      if (age === null) return { name, status: 'ok', message: 'Nothing waiting', value: 0 };
      if (age > this.t.queueLagMs) {
        return {
          name,
          status: 'fail',
          message: `${String(q.waiting)} jobs waiting on ${q.queue}, oldest ${minutes(age)}`,
          value: age,
        };
      }
      return { name, status: 'ok', message: `${String(q.waiting)} waiting`, value: age };
    });
  }

  /**
   * Feed is stale when, during market hours, the newest M1 candle of any
   * active symbol is older than the threshold (or missing).
   */
  feed(latest: { symbol: string; time: Date | null }[] | null, now: Date): MonitorCheck {
    if (latest === null) {
      return {
        name: 'feed',
        status: 'skipped',
        message: 'Market data feed not configured',
        value: null,
      };
    }
    if (!MarketHours.isOpen(now)) {
      return { name: 'feed', status: 'skipped', message: 'Market closed', value: null };
    }
    if (latest.length === 0) {
      return { name: 'feed', status: 'warn', message: 'No active symbols', value: null };
    }
    // An M1 candle opening at t closes at t + 1 min; that's when it can arrive.
    const ages = latest.map((l) => ({
      symbol: l.symbol,
      age: l.time === null ? Infinity : now.getTime() - (l.time.getTime() + 60_000),
    }));
    const stale = ages.filter((a) => a.age > this.t.feedStaleMs);
    const worst = Math.max(...ages.map((a) => a.age));
    if (stale.length > 0) {
      return {
        name: 'feed',
        status: 'fail',
        message: `No new candles for ${stale.map((s) => s.symbol).join(', ')}`,
        value: Number.isFinite(worst) ? worst : null,
      };
    }
    return { name: 'feed', status: 'ok', message: 'Candles are arriving', value: worst };
  }

  failedOrders(count: number | null): MonitorCheck {
    if (count === null) {
      return { name: 'failed-orders', status: 'skipped', message: 'No database', value: null };
    }
    const window = minutes(this.t.failedOrdersWindowMs);
    return count >= this.t.failedOrders
      ? {
          name: 'failed-orders',
          status: 'fail',
          message: `${String(count)} orders failed or were rejected in the last ${window}`,
          value: count,
        }
      : {
          name: 'failed-orders',
          status: 'ok',
          message: `${String(count)} failed in the last ${window}`,
          value: count,
        };
  }
}
