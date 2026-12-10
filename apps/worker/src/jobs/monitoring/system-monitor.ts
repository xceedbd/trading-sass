import type {
  IClock,
  IQueueMonitor,
  Logger,
  MonitorCheck,
  MonitorReport,
  MonitorStore,
} from '@app/core';
import type { Notifier } from '@app/notifications';
import type { MonitoringRepository } from './monitoring.repository.js';
import type { SystemChecks } from './system-checks.js';

export interface SystemMonitorDeps {
  logger: Logger;
  clock: IClock;
  store: MonitorStore;
  queues: IQueueMonitor;
  checks: SystemChecks;
  /** Null without a database (then feed/order checks are skipped). */
  repo: MonitoringRepository | null;
  notifier: Notifier | null;
  /** False when the market-data feed isn't configured. */
  feedConfigured: boolean;
  failedOrdersWindowMs: number;
  /** A failing check alerts again only after this long. */
  alertCooldownMs: number;
  /** How long the report stays readable (a few monitor intervals). */
  reportTtlSeconds: number;
  webBaseUrl: string;
}

const ALERT_KEY = (name: string) => `monitor:alerted:${name}`;

/**
 * Runs every check, stores the report for the admin dashboard / metrics, and
 * alerts admins when a check starts failing (and again after the cooldown)
 * and when it recovers. One broken measurement never stops the others.
 */
export class SystemMonitor {
  constructor(private readonly d: SystemMonitorDeps) {}

  async run(): Promise<MonitorReport> {
    const now = this.d.clock.now();
    const checks: MonitorCheck[] = [
      await this.safe('worker-heartbeat', async () =>
        this.d.checks.heartbeat(await this.d.store.heartbeat(), now),
      ),
      ...(await this.safeMany('queues', async () =>
        this.d.checks.queues(await this.d.queues.counts(now)),
      )),
      await this.safe('feed', async () =>
        this.d.checks.feed(
          this.d.repo === null || !this.d.feedConfigured ? null : await this.d.repo.latestM1(),
          now,
        ),
      ),
      await this.safe('failed-orders', async () =>
        this.d.checks.failedOrders(
          this.d.repo === null
            ? null
            : await this.d.repo.failedOrders(new Date(now.getTime() - this.d.failedOrdersWindowMs)),
        ),
      ),
    ];
    const report: MonitorReport = { checkedAt: now.toISOString(), checks };
    await this.d.store.saveReport(report, this.d.reportTtlSeconds);
    await this.alert(checks, now);
    return report;
  }

  private async safe(name: string, fn: () => Promise<MonitorCheck>): Promise<MonitorCheck> {
    try {
      return await fn();
    } catch (err) {
      this.d.logger.error({ err, check: name }, 'monitor check failed to run');
      return { name, status: 'fail', message: 'The check could not run', value: null };
    }
  }

  private async safeMany(name: string, fn: () => Promise<MonitorCheck[]>): Promise<MonitorCheck[]> {
    try {
      return await fn();
    } catch (err) {
      this.d.logger.error({ err, check: name }, 'monitor check failed to run');
      return [{ name, status: 'fail', message: 'The check could not run', value: null }];
    }
  }

  private async alert(checks: MonitorCheck[], now: Date): Promise<void> {
    for (const check of checks) {
      if (check.status === 'skipped') continue;
      const key = ALERT_KEY(check.name);
      const raw = await this.d.store.get(key);
      const last = raw === null || raw === '' ? null : raw;
      if (check.status === 'fail') {
        this.d.logger.error({ check }, 'monitor check failing');
        const due = last === null || now.getTime() - Date.parse(last) >= this.d.alertCooldownMs;
        if (!due) continue;
        await this.notifyAdmins(`System alert: ${check.name}`, check.message);
        // Kept a day past the cooldown so a recovery after a long outage still reports.
        await this.d.store.set(
          key,
          now.toISOString(),
          Math.ceil(this.d.alertCooldownMs / 1000) + 86_400,
        );
      } else if (check.status === 'ok' && last !== null) {
        await this.notifyAdmins(`Recovered: ${check.name}`, check.message);
        await this.d.store.set(key, '', 1);
      }
    }
  }

  private async notifyAdmins(title: string, body: string): Promise<void> {
    if (this.d.notifier === null || this.d.repo === null) return;
    for (const userId of await this.d.repo.adminIds()) {
      try {
        await this.d.notifier.notify({
          userId,
          type: 'SYSTEM_ALERT',
          title: title.slice(0, 191),
          body,
          url: `${this.d.webBaseUrl}/admin`,
        });
      } catch (err) {
        this.d.logger.error({ err, userId }, 'system alert could not be sent');
      }
    }
  }
}
