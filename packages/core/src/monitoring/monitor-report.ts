import { z } from 'zod';

/** Redis key of the worker heartbeat (ISO time, short TTL). */
export const HEARTBEAT_KEY = 'worker:heartbeat';
/** Redis key of the latest monitoring report (JSON `MonitorReport`). */
export const MONITOR_REPORT_KEY = 'monitor:report';

export const MONITOR_STATUSES = ['ok', 'warn', 'fail', 'skipped'] as const;
export type MonitorStatus = (typeof MONITOR_STATUSES)[number];

export const monitorCheckSchema = z.object({
  /** Stable id, e.g. `feed`, `queue-lag:execution`, `failed-orders`. */
  name: z.string().min(1).max(64),
  status: z.enum(MONITOR_STATUSES),
  /** One sentence for admins. */
  message: z.string().max(300),
  /** The measured number (ms, count…), for metrics. */
  value: z.number().nullable(),
});
export type MonitorCheck = z.output<typeof monitorCheckSchema>;

export const monitorReportSchema = z.object({
  checkedAt: z.iso.datetime(),
  checks: z.array(monitorCheckSchema),
});
export type MonitorReport = z.output<typeof monitorReportSchema>;

/** The subset of an ioredis client the monitoring stores use. */
export interface KeyValueClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>;
}

/** Reads/writes the report and heartbeat keys (shared by the API and the worker). */
export class MonitorStore {
  constructor(private readonly redis: KeyValueClient) {}

  async report(): Promise<MonitorReport | null> {
    const raw = await this.redis.get(MONITOR_REPORT_KEY);
    if (raw === null) return null;
    try {
      const parsed = monitorReportSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async saveReport(report: MonitorReport, ttlSeconds: number): Promise<void> {
    await this.redis.set(MONITOR_REPORT_KEY, JSON.stringify(report), 'EX', ttlSeconds);
  }

  /** Time of the last worker heartbeat, or null when missing/expired. */
  async heartbeat(): Promise<Date | null> {
    const raw = await this.redis.get(HEARTBEAT_KEY);
    if (raw === null) return null;
    const time = Date.parse(raw);
    return Number.isNaN(time) ? null : new Date(time);
  }

  async get(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  async set(key: string, value: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, value, 'EX', ttlSeconds);
  }
}
