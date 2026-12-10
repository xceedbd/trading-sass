import {
  BaseService,
  inject,
  injectable,
  NotFoundError,
  TOKENS,
  UnauthorizedError,
  type IClock,
  type IQueueMonitor,
  type Logger,
  type MonitorCheck,
} from '@app/core';
import type { SystemCheckStatus, SystemStatusDto } from '@app/shared';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { ApiConfig } from '../../config/api-env.js';
import { MetricsFormatter } from './metrics-formatter.js';
import { MonitoringRepository } from './monitoring.repository.js';

/** The worker beats every minute by default; 5 min without one means it's down. */
const HEARTBEAT_STALE_MS = 5 * 60_000;
/** The monitor runs every minute by default; an older report means it stopped. */
const REPORT_STALE_MS = 5 * 60_000;
const RANK: Record<SystemCheckStatus, number> = { skipped: -1, ok: 0, warn: 1, fail: 2 };

/**
 * System health for admins and monitoring tools (F-043): the worker's latest
 * monitor report plus live checks the API can make itself (is the worker
 * alive, is the monitor running), and a Prometheus metrics view.
 */
@injectable()
export class MonitoringService extends BaseService {
  private readonly metricsToken: string | undefined;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @inject(TOKENS.Config) config: ApiConfig,
    @inject(TOKENS.QueueMonitor) private readonly queues: IQueueMonitor,
    private readonly repo: MonitoringRepository,
  ) {
    super(logger);
    this.metricsToken = config.get('METRICS_TOKEN');
  }

  async status(): Promise<SystemStatusDto> {
    if (!this.repo.available) {
      return {
        status: 'warn',
        workerHeartbeatAt: null,
        checkedAt: null,
        checks: [
          { name: 'redis', status: 'warn', message: 'Redis is not configured', value: null },
        ],
      };
    }
    const now = this.clock.now();
    const [heartbeat, report] = await Promise.all([this.repo.heartbeat(), this.repo.report()]);
    const live: MonitorCheck[] = [];
    const beatAge = heartbeat === null ? null : now.getTime() - heartbeat.getTime();
    if (beatAge === null || beatAge > HEARTBEAT_STALE_MS) {
      live.push({
        name: 'worker-heartbeat',
        status: 'fail',
        message: 'The worker is not running',
        value: beatAge,
      });
    }
    const reportAge = report === null ? null : now.getTime() - Date.parse(report.checkedAt);
    if (reportAge === null || reportAge > REPORT_STALE_MS) {
      live.push({
        name: 'monitor',
        status: 'fail',
        message: 'The system monitor has not run recently',
        value: reportAge,
      });
    }
    // Live checks replace the report's version of the same check.
    const names = new Set(live.map((c) => c.name));
    const checks = [...live, ...(report?.checks ?? []).filter((c) => !names.has(c.name))];
    const worst = checks.reduce<SystemCheckStatus>(
      (w, c) => (RANK[c.status] > RANK[w] ? c.status : w),
      'ok',
    );
    return {
      status: worst,
      workerHeartbeatAt: heartbeat?.toISOString() ?? null,
      checkedAt: report?.checkedAt ?? null,
      checks,
    };
  }

  /** Prometheus text. Off (404) without METRICS_TOKEN; wrong token = 401. */
  async metrics(authorization: string | undefined): Promise<string> {
    if (this.metricsToken === undefined) throw new NotFoundError('Metrics');
    const given = /^Bearer (.+)$/.exec(authorization ?? '')?.[1] ?? '';
    if (!MonitoringService.same(given, this.metricsToken)) {
      throw new UnauthorizedError('Metrics token required');
    }
    const now = this.clock.now();
    const [status, queues, heartbeat] = await Promise.all([
      this.status(),
      this.queues.counts(now).catch((err: unknown) => {
        this.logger.error({ err }, 'queue counts unavailable for metrics');
        return [];
      }),
      this.repo.heartbeat(),
    ]);
    return MetricsFormatter.format({
      status,
      queues,
      heartbeatAgeSeconds: heartbeat === null ? null : (now.getTime() - heartbeat.getTime()) / 1000,
      uptimeSeconds: process.uptime(),
    });
  }

  private static same(a: string, b: string): boolean {
    const digest = (s: string) => createHash('sha256').update(s).digest();
    return timingSafeEqual(digest(a), digest(b));
  }
}
