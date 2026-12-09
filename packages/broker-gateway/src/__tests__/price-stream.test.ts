import { LoggerFactory } from '@app/core';
import { describe, expect, it } from 'vitest';
import type { BrokerPrice, IBrokerGateway } from '../index.js';
import { PollingPriceStream } from '../index.js';

/** Only getPrice is used by the stream. */
const gatewayWithPrices = (prices: Record<string, (BrokerPrice | Error)[]>): IBrokerGateway =>
  ({
    getPrice: (_account: string, symbol: string) => {
      const next = prices[symbol]?.shift();
      if (next === undefined || next instanceof Error) {
        return Promise.reject(next ?? new Error('no price'));
      }
      return Promise.resolve(next);
    },
  }) as unknown as IBrokerGateway;

const price = (symbol: string, bid: string, ask: string): BrokerPrice => ({
  symbol,
  bid,
  ask,
  time: new Date('2026-12-09T10:00:00Z'),
});

describe('PollingPriceStream', () => {
  it('emits only changed prices and keeps going when one symbol fails', async () => {
    const gateway = gatewayWithPrices({
      EURUSD: [
        price('EURUSD', '1.1', '1.2'),
        price('EURUSD', '1.1', '1.2'),
        price('EURUSD', '1.3', '1.4'),
      ],
      XAUUSD: [new Error('timeout'), price('XAUUSD', '2650', '2650.3'), new Error('timeout')],
    });
    const stream = new PollingPriceStream(LoggerFactory.silent(), gateway, 'acc', [
      'EURUSD',
      'XAUUSD',
    ]);
    const seen: string[] = [];
    const unsubscribe = stream.subscribe((p) => seen.push(`${p.symbol}:${p.bid}`));
    await stream.poll();
    await stream.poll();
    await stream.poll();
    expect(seen).toEqual(['EURUSD:1.1', 'XAUUSD:2650', 'EURUSD:1.3']);
    unsubscribe();
  });

  it('schedules the next round only while running', async () => {
    const timers: (() => void)[] = [];
    const gateway = gatewayWithPrices({
      EURUSD: [price('EURUSD', '1', '2'), price('EURUSD', '1', '3')],
    });
    const stream = new PollingPriceStream(LoggerFactory.silent(), gateway, 'acc', ['EURUSD'], {
      intervalMs: 1000,
      setTimer: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clearTimer: () => undefined,
    });
    const seen: string[] = [];
    stream.subscribe((p) => seen.push(p.ask));
    stream.start();
    await new Promise((r) => setImmediate(r));
    expect(timers).toHaveLength(1);
    timers[0]!();
    await new Promise((r) => setImmediate(r));
    expect(seen).toEqual(['2', '3']);
    stream.stop();
    timers[1]?.();
    await new Promise((r) => setImmediate(r));
    expect(timers).toHaveLength(2);
  });
});
