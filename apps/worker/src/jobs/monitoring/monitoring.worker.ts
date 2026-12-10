import {
  BaseWorker,
  QUEUE_NAMES,
  type Logger,
  type MonitorReport,
  type WorkerJob,
} from '@app/core';
import { z } from 'zod';

export const MONITOR_JOB = 'check';

const checkSchema = z.object({});
type CheckJob = z.output<typeof checkSchema>;

export interface ISystemMonitor {
  run(): Promise<MonitorReport>;
}

/** Monitoring queue (F-043): runs every MONITOR_INTERVAL_MS. */
export class MonitoringWorker extends BaseWorker<CheckJob, MonitorReport> {
  readonly queueName = QUEUE_NAMES.MONITORING;
  protected override readonly schema = checkSchema;

  constructor(
    logger: Logger,
    private readonly monitor: ISystemMonitor,
  ) {
    super(logger);
  }

  protected async process(_job: WorkerJob<CheckJob>): Promise<MonitorReport> {
    return this.monitor.run();
  }
}
