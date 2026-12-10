import { inject, injectable, type MonitorReport } from '@app/core';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { MonitorBox } from './monitor-box.js';

/**
 * Reads the worker's heartbeat and monitor report. Not Prisma: the data lives
 * in Redis, written by the worker's system monitor (F-043).
 */
@injectable()
export class MonitoringRepository {
  constructor(@inject(API_TOKENS.Monitor) private readonly box: MonitorBox) {}

  get available(): boolean {
    return this.box.store !== null;
  }

  async heartbeat(): Promise<Date | null> {
    return this.box.store === null ? null : this.box.store.heartbeat();
  }

  async report(): Promise<MonitorReport | null> {
    return this.box.store === null ? null : this.box.store.report();
  }
}
