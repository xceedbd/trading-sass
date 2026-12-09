import type { Logger } from '@app/core';
import type { BrokerPrice, IBrokerGateway } from './broker-gateway.js';

export type PriceListener = (price: BrokerPrice) => void;

export interface PollingPriceStreamOptions {
  intervalMs?: number;
  /** Injected for tests. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/**
 * Price updates for a set of symbols on one account. v1 polls the provider's
 * current-price endpoint (which keeps a live subscription on the provider side);
 * a WebSocket implementation can replace it behind the same API later.
 * Only changed prices are emitted; a failing symbol never stops the others.
 */
export class PollingPriceStream {
  private readonly listeners = new Set<PriceListener>();
  private readonly last = new Map<string, string>();
  private readonly intervalMs: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private handle: unknown = null;
  private running = false;

  constructor(
    private readonly logger: Logger,
    private readonly gateway: IBrokerGateway,
    private readonly providerAccountId: string,
    private readonly symbols: readonly string[],
    options: PollingPriceStreamOptions = {},
  ) {
    this.intervalMs = options.intervalMs ?? 2_500;
    this.setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer =
      options.clearTimer ??
      ((h) => {
        clearTimeout(h as ReturnType<typeof setTimeout>);
      });
  }

  subscribe(listener: PriceListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.handle !== null) this.clearTimer(this.handle);
    this.handle = null;
  }

  /** One polling round; exposed for tests. */
  async poll(): Promise<void> {
    await Promise.all(
      this.symbols.map(async (symbol) => {
        try {
          const price = await this.gateway.getPrice(this.providerAccountId, symbol);
          const key = `${price.bid}/${price.ask}`;
          if (this.last.get(symbol) === key) return;
          this.last.set(symbol, key);
          for (const listener of this.listeners) listener(price);
        } catch (error) {
          this.logger.warn({ err: error, symbol }, 'price poll failed');
        }
      }),
    );
  }

  private isRunning(): boolean {
    return this.running;
  }

  private async tick(): Promise<void> {
    if (!this.isRunning()) return;
    await this.poll();
    // stop() may have been called while polling.
    if (this.isRunning()) this.handle = this.setTimer(() => void this.tick(), this.intervalMs);
  }
}
