import { describe, expect, it } from 'vitest';
import { ZoneConfig } from '../config/zone-config.js';
import { EngineError } from '../core/errors.js';
import { ZoneDetector, type ZoneDetectorInput } from '../zones/zone-detector.js';
import type { Zone } from '../zones/types.js';
import { legs, prefix, seriesOf, type Row } from './fixtures.js';
import { MULTI_BASE, SINGLE_PIVOT, mirror, structureOf } from './zone-fixtures.js';

const run = (rows: Row[], params: object = {}, extra: Partial<ZoneDetectorInput> = {}) => {
  const series = seriesOf(rows);
  const { atr, structure } = structureOf(series);
  return new ZoneDetector(ZoneConfig.parse(params)).detect({ series, atr, structure, ...extra });
};
const pivots = (zones: Zone[]) => zones.filter((z) => z.origin.startsWith('pivot'));
const only = (zones: Zone[], origin: Zone['origin']): Zone => {
  const found = zones.filter((z) => z.origin === origin);
  expect(found).toHaveLength(1);
  return found[0] as Zone;
};

describe('ZoneDetector – pivot zones (§3)', () => {
  it('single candle: last opposite-colour candle before the impulse that caused the BOS', () => {
    const zone = only(run(SINGLE_PIVOT).zones, 'pivot-single');
    expect(zone).toMatchObject({
      id: 'pivot-single:demand:7-7',
      kind: 'demand',
      top: 100, // body top
      bottom: 97, // wick low (bodyToWick)
      createdAt: 9,
      eventIndex: 9,
      leftFvg: true, // bar 8 left a 101…104 gap
      status: 'fresh',
      isPoi: true,
    });
  });

  it('zone bounds follow the body / wick / bodyToWick setting', () => {
    const area = (zoneBounds: string) => {
      const z = only(run(SINGLE_PIVOT, { zoneBounds }).zones, 'pivot-single');
      return [z.top, z.bottom];
    };
    expect(area('body')).toEqual([100, 98]);
    expect(area('wick')).toEqual([101, 97]);
    expect(area('bodyToWick')).toEqual([100, 97]);
  });

  it('multi candle: the small-candle base before the impulse (auto picks it over a single candle)', () => {
    expect(only(run(MULTI_BASE).zones, 'pivot-multi')).toMatchObject({
      id: 'pivot-multi:demand:6-8',
      top: 102,
      bottom: 100,
    });
    expect(pivots(run(MULTI_BASE, { pivotMode: 'single' }).zones).map((z) => z.id)).toEqual([
      'pivot-single:demand:7-7',
    ]);
    expect(pivots(run(SINGLE_PIVOT, { pivotMode: 'multi' }).zones)).toEqual([]);
  });

  it('needs an impulse of ≥ impulseAtr × ATR', () => {
    expect(pivots(run(SINGLE_PIVOT, { impulseAtr: 5 }).zones)).toEqual([]);
  });

  it('mirrors for supply on a bearish BOS', () => {
    expect(only(run(mirror(SINGLE_PIVOT)).zones, 'pivot-single')).toMatchObject({
      id: 'pivot-single:supply:7-7',
      kind: 'supply',
      top: 103,
      bottom: 100,
      createdAt: 9,
    });
  });
});

describe('ZoneDetector – range zones (§3)', () => {
  const range = { startIndex: 4, endIndex: 8, top: 114, bottom: 100 };

  it('a range the breaking leg started in becomes a zone, plus its internal range', () => {
    const { zones } = run(MULTI_BASE, { internalRangeCandles: 3 }, { ranges: [range] });
    expect(only(zones, 'range')).toMatchObject({
      id: 'range:demand:4-8',
      top: 114,
      bottom: 100,
      createdAt: 10,
    });
    expect(only(zones, 'internal-range')).toMatchObject({
      id: 'internal-range:demand:6-8',
      top: 102,
      bottom: 100,
    });
  });

  it('ignores a range the leg did not start in', () => {
    const { zones } = run(MULTI_BASE, {}, { ranges: [{ ...range, startIndex: 0, endIndex: 3 }] });
    expect(zones.filter((z) => z.origin === 'range')).toEqual([]);
  });
});

describe('ZoneDetector – validity (§3)', () => {
  // Pivot demand zone 97…100 created at bar 9; price is at 116 afterwards.
  const zoneAfter = (tail: Row[]) =>
    run([...SINGLE_PIVOT, ...tail]).zones.find((z) => z.id === 'pivot-single:demand:7-7');

  it('fresh until touched', () => {
    expect(zoneAfter([[116, 118, 104, 106]])).toMatchObject({
      status: 'fresh',
      tests: 0,
      isPoi: true,
    });
  });

  it('tested when price enters without reaching 50%; a POI only while tests ≤ 1', () => {
    const once: Row[] = [
      [116, 117, 99, 104],
      [104, 110, 103, 109],
    ];
    expect(zoneAfter(once)).toMatchObject({ status: 'tested', tests: 1, isPoi: true });
    expect(zoneAfter([...once, [109, 110, 99, 105]])).toMatchObject({
      status: 'tested',
      tests: 2,
      isPoi: false,
    });
  });

  it('mitigated once price trades through 50% of the zone', () => {
    expect(zoneAfter([[116, 117, 98, 103]])).toMatchObject({ status: 'mitigated', isPoi: false });
  });

  it('invalid when a candle closes through the far side', () => {
    expect(zoneAfter([[116, 117, 95, 96]])).toMatchObject({
      status: 'invalid',
      invalidatedAt: 12,
      isPoi: false,
    });
  });
});

describe('ZoneDetector – breaker / flip (§3, §9)', () => {
  it('a demand zone closed through by the move that breaks structure becomes supply', () => {
    // Close 96 < 97 invalidates the zone and is the CHoCH below the protected 97 low.
    const { zones } = run([...SINGLE_PIVOT, [116, 117, 95, 96], [96, 98, 94, 97]]);
    expect(only(zones, 'breaker')).toMatchObject({
      id: 'breaker:supply:7-7',
      kind: 'supply',
      top: 100,
      bottom: 97,
      createdAt: 12,
      flippedFrom: 'pivot-single:demand:7-7',
      tests: 1, // retested from below by bar 13 (high 98, < 50%)
      status: 'tested',
    });
  });

  it('no breaker when no structure break confirms the close-through', () => {
    // Body zone 98…100 closes through at 97, which is not below the protected 97 low.
    const { zones } = run([...SINGLE_PIVOT, [116, 117, 97, 97], [97, 99, 97, 98]], {
      zoneBounds: 'body',
    });
    expect(zones.find((z) => z.id === 'pivot-single:demand:7-7')).toMatchObject({
      status: 'invalid',
      invalidatedAt: 12,
    });
    expect(zones.some((z) => z.origin === 'breaker')).toBe(false);
  });
});

describe('ZoneDetector – extreme vs decisional', () => {
  it('first break of the trend run is extreme, the latest is decisional', () => {
    const zones = pivots(run(legs([100, 120, 110, 130, 120, 140, 130])).zones);
    expect(zones.map((z) => [z.id, z.top, z.bottom, z.role])).toEqual([
      ['pivot-single:demand:7-7', 113, 110, 'extreme'],
      ['pivot-single:demand:15-15', 123, 120, 'decisional'],
    ]);
  });

  it('zones against the trend get no role', () => {
    const zones = pivots(run(legs([100, 120, 110, 130, 120, 140, 115, 125, 105, 112])).zones);
    expect(zones.filter((z) => z.kind === 'demand').every((z) => z.role === null)).toBe(true);
    expect(zones.filter((z) => z.kind === 'supply').map((z) => z.role)).toEqual([
      'extreme',
      'decisional',
    ]);
  });
});

describe('ZoneDetector – score (§3)', () => {
  it('scores BOS + FVG + freshness without context', () => {
    expect(only(run(SINGLE_PIVOT).zones, 'pivot-single').score).toBe(25 + 20 + 10);
  });

  it('adds sweep, premium/discount and HTF alignment from context', () => {
    const zone = only(
      run(
        SINGLE_PIVOT,
        {},
        {
          sweeps: [{ index: 6, direction: 'down' }],
          htfBias: 'bullish',
          dealingRange: { top: 120, bottom: 90 },
        },
      ).zones,
      'pivot-single',
    );
    expect(zone.score).toBe(100);
    const wrongSide = only(
      run(
        SINGLE_PIVOT,
        {},
        {
          sweeps: [{ index: 6, direction: 'up' }],
          htfBias: 'bearish',
          dealingRange: { top: 100, bottom: 60 },
        },
      ).zones,
      'pivot-single',
    );
    expect(wrongSide.score).toBe(55);
  });
});

describe('ZoneDetector – no look-ahead', () => {
  it('a prefix sees exactly the zones created before its end, with the same bounds', () => {
    const series = seriesOf(
      legs([100, 130, 112, 150, 120, 160, 90, 125, 105, 140, 118, 150, 95], 5),
    );
    const identity = (z: Zone) => [
      z.id,
      z.kind,
      z.top,
      z.bottom,
      z.createdAt,
      z.eventIndex,
      z.leftFvg,
      z.flippedFrom,
    ];
    const detect = (k: number) => {
      const part = prefix(series, k);
      const { atr, structure } = structureOf(part);
      return new ZoneDetector().detect({ series: part, atr, structure }).zones;
    };
    const full = detect(series.length);
    expect(full.filter((z) => z.origin.startsWith('pivot')).length).toBeGreaterThanOrEqual(3);
    expect(full.some((z) => z.origin === 'breaker')).toBe(true);
    for (let k = 1; k <= series.length; k++) {
      expect(detect(k).map(identity)).toEqual(full.filter((z) => z.createdAt < k).map(identity));
    }
  });
});

describe('ZoneConfig', () => {
  it('rejects bad params and score weights that do not sum to 100', () => {
    expect(() => ZoneConfig.parse({ fvgFillPct: 75 })).toThrow(EngineError);
    expect(() => ZoneConfig.parse({ scoreWeights: { freshness: 20 } })).toThrow(/sum to 100/);
  });
});
