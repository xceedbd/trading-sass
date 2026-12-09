import { LIVE_EVENTS_CHANNEL, liveMessageSchema, type LiveMessage, type Logger } from '@app/core';

/** The part of an ioredis connection in subscriber mode that this class uses. */
export interface ILiveSubscription {
  subscribe(channel: string): Promise<unknown>;
  on(event: 'message', listener: (channel: string, message: string) => void): unknown;
  quit(): Promise<unknown>;
}

/** Relays worker messages from the Redis live channel to `deliver` (the gateway). */
export class RedisLiveSubscriber {
  constructor(
    private readonly logger: Logger,
    private readonly redis: ILiveSubscription,
    private readonly deliver: (message: LiveMessage) => void,
  ) {}

  async start(): Promise<void> {
    this.redis.on('message', (channel, raw) => {
      if (channel !== LIVE_EVENTS_CHANNEL) return;
      const message = RedisLiveSubscriber.parse(raw);
      if (message === null) {
        this.logger.warn({ channel }, 'ignored malformed live message');
        return;
      }
      this.deliver(message);
    });
    await this.redis.subscribe(LIVE_EVENTS_CHANNEL);
  }

  async stop(): Promise<void> {
    await this.redis.quit();
  }

  static parse(raw: string): LiveMessage | null {
    try {
      const parsed = liveMessageSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
