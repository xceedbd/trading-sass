import { LIVE_EVENTS_CHANNEL, type ILivePublisher, type LiveMessage } from '@app/core';
import type { Redis } from 'ioredis';

/** Publishes live events on Redis; every API instance relays them to sockets. */
export class RedisLivePublisher implements ILivePublisher {
  constructor(private readonly redis: Pick<Redis, 'publish'>) {}

  async publish(message: LiveMessage): Promise<void> {
    await this.redis.publish(LIVE_EVENTS_CHANNEL, JSON.stringify(message));
  }
}
