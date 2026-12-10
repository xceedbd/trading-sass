import type { QueueCounts } from '@app/core';
import type { SystemStatusDto } from '@app/shared';

const STATUS_VALUE = { ok: 0, warn: 1, fail: 2 } as const;

const label = (value: string): string => value.replace(/["\\\n]/g, '_');

/** Prometheus text exposition (version 0.0.4) of the system's health (F-043). */
export class MetricsFormatter {
  static format(input: {
    status: SystemStatusDto;
    queues: QueueCounts[];
    heartbeatAgeSeconds: number | null;
    uptimeSeconds: number;
  }): string {
    const lines: string[] = [];
    const gauge = (name: string, help: string, samples: [string, number][]) => {
      lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} gauge`);
      for (const [labels, value] of samples) lines.push(`${name}${labels} ${String(value)}`);
    };
    gauge('trading_api_up', 'API process is serving requests.', [['', 1]]);
    gauge('trading_api_uptime_seconds', 'Seconds since the API process started.', [
      ['', Math.floor(input.uptimeSeconds)],
    ]);
    if (input.heartbeatAgeSeconds !== null) {
      gauge('trading_worker_heartbeat_age_seconds', 'Seconds since the last worker heartbeat.', [
        ['', Math.floor(input.heartbeatAgeSeconds)],
      ]);
    }
    const q = (field: 'waiting' | 'active' | 'delayed' | 'failed') =>
      input.queues.map((c): [string, number] => [`{queue="${label(c.queue)}"}`, c[field]]);
    gauge('trading_queue_waiting', 'Jobs waiting per queue.', q('waiting'));
    gauge('trading_queue_active', 'Jobs running per queue.', q('active'));
    gauge('trading_queue_delayed', 'Delayed jobs per queue.', q('delayed'));
    gauge('trading_queue_failed', 'Failed jobs kept per queue.', q('failed'));
    gauge(
      'trading_queue_oldest_waiting_seconds',
      'Age of the oldest waiting job per queue (0 when idle).',
      input.queues.map((c): [string, number] => [
        `{queue="${label(c.queue)}"}`,
        Math.floor((c.oldestWaitingMs ?? 0) / 1000),
      ]),
    );
    const checks = input.status.checks.filter(
      (c): c is typeof c & { status: 'ok' | 'warn' | 'fail' } => c.status !== 'skipped',
    );
    gauge(
      'trading_check_status',
      'Monitor check result: 0 ok, 1 warn, 2 fail.',
      checks.map((c): [string, number] => [`{check="${label(c.name)}"}`, STATUS_VALUE[c.status]]),
    );
    return `${lines.join('\n')}\n`;
  }
}
