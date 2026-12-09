import {
  BaseService,
  inject,
  injectAll,
  injectable,
  TOKENS,
  type IClock,
  type Logger,
} from '@app/core';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { IHealthCheck } from './health-check.js';

export type DependencyStatus = 'up' | 'down';

export interface HealthReport {
  status: 'ok' | 'degraded';
  version: string;
  time: string;
  uptimeSeconds: number;
  checks: Record<string, DependencyStatus>;
}

const CHECK_TIMEOUT_MS = 2_000;

@injectable()
export class HealthService extends BaseService {
  private readonly startedAt: number;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    @injectAll(API_TOKENS.HealthChecks) private readonly checks: IHealthCheck[],
    @inject('APP_VERSION') private readonly version: string,
  ) {
    super(logger);
    this.startedAt = clock.now().getTime();
  }

  async report(): Promise<HealthReport> {
    const results = await Promise.all(
      this.checks.map(async (c) => [c.name, await this.run(c)] as const),
    );
    const checks = Object.fromEntries(results);
    const now = this.clock.now();
    return {
      status: results.every(([, s]) => s === 'up') ? 'ok' : 'degraded',
      version: this.version,
      time: now.toISOString(),
      uptimeSeconds: Math.floor((now.getTime() - this.startedAt) / 1000),
      checks,
    };
  }

  private async run(check: IHealthCheck): Promise<DependencyStatus> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        check.check(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('timeout'));
          }, CHECK_TIMEOUT_MS);
        }),
      ]);
      return 'up';
    } catch (error) {
      this.logger.warn({ check: check.name, err: error }, 'health check failed');
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }
}
