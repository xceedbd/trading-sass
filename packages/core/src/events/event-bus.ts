import type { Logger } from '../logger/index.js';

export type EventHandler<T> = (payload: T) => void | Promise<void>;

/**
 * Publish/subscribe between modules. `TEvents` maps event names to payloads,
 * e.g. `{ 'candle.closed': CandleClosed; 'signal.created': SignalCreated }`.
 * In-memory now; a Redis-backed implementation can replace it later.
 */
export interface IEventBus<TEvents extends Record<string, unknown> = Record<string, unknown>> {
  publish<K extends keyof TEvents & string>(event: K, payload: TEvents[K]): Promise<void>;
  subscribe<K extends keyof TEvents & string>(
    event: K,
    handler: EventHandler<TEvents[K]>,
  ): () => void;
}

export class InMemoryEventBus<
  TEvents extends Record<string, unknown> = Record<string, unknown>,
> implements IEventBus<TEvents> {
  private readonly handlers = new Map<string, Set<EventHandler<never>>>();

  constructor(private readonly logger?: Logger) {}

  subscribe<K extends keyof TEvents & string>(
    event: K,
    handler: EventHandler<TEvents[K]>,
  ): () => void {
    let set = this.handlers.get(event);
    if (set === undefined) {
      set = new Set();
      this.handlers.set(event, set);
    }
    const stored = handler as EventHandler<never>;
    set.add(stored);
    return () => {
      set.delete(stored);
    };
  }

  /** Runs every handler; one failing handler does not stop the others. */
  async publish<K extends keyof TEvents & string>(event: K, payload: TEvents[K]): Promise<void> {
    const set = this.handlers.get(event);
    if (set === undefined) return;
    const results = await Promise.allSettled(
      [...set].map(async (handler) => {
        await (handler as EventHandler<TEvents[K]>)(payload);
      }),
    );
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger?.error({ err: result.reason, event }, 'event handler failed');
      }
    }
  }
}
