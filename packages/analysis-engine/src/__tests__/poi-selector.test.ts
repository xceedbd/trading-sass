import { describe, expect, it } from 'vitest';
import { PoiSelector } from '../zones/poi-selector.js';
import type { Zone } from '../zones/types.js';

const zone = (id: string, over: Partial<Zone>): Zone => ({
  id,
  kind: 'demand',
  origin: 'pivot-single',
  top: 100,
  bottom: 95,
  baseStart: 0,
  baseEnd: 0,
  createdAt: 0,
  eventIndex: 0,
  leftFvg: false,
  status: 'fresh',
  tests: 0,
  invalidatedAt: null,
  flippedFrom: null,
  role: null,
  score: 50,
  isPoi: true,
  ...over,
});

const range = { top: 200, bottom: 80 }; // EQ 140
const selector = new PoiSelector();

describe('PoiSelector (§3 select POI)', () => {
  it('picks the highest-score valid zone on the bias side, in discount for longs', () => {
    const zones = [
      zone('low-score', { score: 40 }),
      zone('best', { score: 80 }),
      zone('not-poi', { score: 95, isPoi: false, status: 'mitigated' }),
      zone('premium', { score: 99, top: 160, bottom: 150 }),
      zone('supply', { score: 99, kind: 'supply' }),
    ];
    expect(selector.select(zones, 'bullish', range)?.id).toBe('best');
  });

  it('picks supply in premium for shorts', () => {
    const zones = [
      zone('s1', { kind: 'supply', top: 170, bottom: 160 }),
      zone('s-discount', { kind: 'supply', score: 90 }),
    ];
    expect(selector.select(zones, 'bearish', range)?.id).toBe('s1');
  });

  it('prefers the most recent zone on a score tie and returns null for neutral bias or no candidate', () => {
    const zones = [zone('old', { createdAt: 3 }), zone('new', { createdAt: 9 })];
    expect(selector.select(zones, 'bullish', range)?.id).toBe('new');
    expect(selector.select(zones, 'neutral', range)).toBeNull();
    expect(selector.select(zones, 'bearish', range)).toBeNull();
  });
});
