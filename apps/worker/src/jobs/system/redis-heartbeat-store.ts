import type { Redis } from 'ioredis';
import type { IHeartbeatStore } from './heartbeat.worker.js';

export class RedisHeartbeatStore implements IHeartbeatStore {
  constructor(private readonly redis: Redis) {}

  async record(key: string, isoTime: string, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, isoTime, 'EX', ttlSeconds);
  }
}
