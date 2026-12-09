import type { IClock, IManagedWorker, Logger } from '@app/core';
import type { Redis } from 'ioredis';
import { HeartbeatWorker } from './system/heartbeat.worker.js';
import { RedisHeartbeatStore } from './system/redis-heartbeat-store.js';

export interface WorkerDeps {
  logger: Logger;
  clock: IClock;
  redis: Redis;
}

/** Every worker in the system. New workers (market data, execution...) are added here. */
export const createWorkers = (deps: WorkerDeps): IManagedWorker[] => [
  new HeartbeatWorker(deps.logger, deps.clock, new RedisHeartbeatStore(deps.redis)),
];
