import type { IClock } from '../time/index.js';
import { SystemClock } from '../time/index.js';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  /** Consecutive failures before opening. */
  failureThreshold: number;
  /** How long to stay open before letting one trial call through. */
  resetTimeoutMs: number;
}

/** Stops hammering a failing external service; lets one trial call through after a pause. */
export class CircuitBreaker {
  private state: CircuitState = 'CLOSED';
  private failures = 0;
  private openedAt = 0;

  constructor(
    private readonly options: CircuitBreakerOptions,
    private readonly clock: IClock = new SystemClock(),
  ) {}

  get currentState(): CircuitState {
    if (this.state === 'OPEN' && this.elapsedSinceOpen() >= this.options.resetTimeoutMs) {
      return 'HALF_OPEN';
    }
    return this.state;
  }

  canRequest(): boolean {
    const state = this.currentState;
    if (state === 'HALF_OPEN') this.state = 'HALF_OPEN';
    return state !== 'OPEN';
  }

  recordSuccess(): void {
    this.failures = 0;
    this.state = 'CLOSED';
  }

  recordFailure(): void {
    this.failures += 1;
    if (this.state === 'HALF_OPEN' || this.failures >= this.options.failureThreshold) {
      this.state = 'OPEN';
      this.openedAt = this.clock.now().getTime();
    }
  }

  private elapsedSinceOpen(): number {
    return this.clock.now().getTime() - this.openedAt;
  }
}
