import { describe, expect, it, vi } from 'vitest';
import {
  FixedClock,
  InMemoryEventBus,
  SystemClock,
  TOKENS,
  createChildContainer,
  inject,
  injectable,
  type IClock,
} from '../index.js';

@injectable()
class NeedsClock {
  constructor(@inject(TOKENS.Clock) readonly clock: IClock) {}
}

describe('DI container', () => {
  it('injects interfaces by token, isolated per child container', () => {
    const a = createChildContainer();
    const b = createChildContainer();
    a.registerInstance(TOKENS.Clock, new FixedClock('2026-05-01T00:00:00Z'));
    b.registerInstance(TOKENS.Clock, new SystemClock());
    expect(a.resolve(NeedsClock).clock).toBeInstanceOf(FixedClock);
    expect(b.resolve(NeedsClock).clock).toBeInstanceOf(SystemClock);
  });
});

describe('FixedClock', () => {
  it('can be set and advanced', () => {
    const clock = new FixedClock('2026-01-01T00:00:00.000Z');
    clock.advance(60_000);
    expect(clock.now().toISOString()).toBe('2026-01-01T00:01:00.000Z');
    clock.set('2027-01-01T00:00:00.000Z');
    expect(clock.now().getUTCFullYear()).toBe(2027);
  });
});

describe('InMemoryEventBus', () => {
  type Events = { 'signal.created': { id: string } };

  it('delivers to subscribers and supports unsubscribe', async () => {
    const bus = new InMemoryEventBus<Events>();
    const handler = vi.fn();
    const off = bus.subscribe('signal.created', handler);
    await bus.publish('signal.created', { id: 's1' });
    off();
    await bus.publish('signal.created', { id: 's2' });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith({ id: 's1' });
  });

  it('isolates failing handlers', async () => {
    const bus = new InMemoryEventBus<Events>();
    const ok = vi.fn();
    bus.subscribe('signal.created', () => {
      throw new Error('boom');
    });
    bus.subscribe('signal.created', ok);
    await expect(bus.publish('signal.created', { id: 'x' })).resolves.toBeUndefined();
    expect(ok).toHaveBeenCalledOnce();
  });
});
