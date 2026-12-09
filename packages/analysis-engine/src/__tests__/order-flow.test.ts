import { describe, expect, it } from 'vitest';
import { RangeConfig } from '../config/range-config.js';
import { ZoneConfig } from '../config/zone-config.js';
import type { CandleSeries } from '../core/candle.js';
import { AtrIndicator } from '../indicators/atr.js';
import { FractalOrderFlow, OrderFlowStateMachine } from '../orderflow/order-flow-state-machine.js';
import { RangeDetector } from '../ranges/range-detector.js';
import { StructureAnalyzer } from '../structure/structure-analyzer.js';
import { SwingDetector } from '../structure/swing-detector.js';
import { ZoneDetector } from '../zones/zone-detector.js';
import { legs, prefix, seriesOf, type Row } from './fixtures.js';

/** Range 100–110 (bars 0–20), breakout + BOS up @22, pullback into the range @26, BOS up @29. */
const BOX = legs([105, 110, 100, 110, 100, 110, 100, 105], 3);
const RIMC: Row[] = [
  ...BOX,
  [105, 108, 104, 107],
  [107, 118, 107, 117], // 22: closes above the range high and the 110 swing high
  [117, 122, 116, 121],
  [121, 123, 118, 119], // 24: swing high 123
  [119, 120, 112, 113],
  [113, 114, 108, 110], // 26: back into the range zone
  [110, 116, 109, 115],
  [115, 121, 114, 120],
  [120, 126, 119, 125], // 29: BOS above 123 = continuation
  [125, 127, 123, 126],
];

function orderFlow(series: CandleSeries, swingN = 2) {
  const atr = new AtrIndicator(3).detect(series);
  const swings = new SwingDetector({ n: swingN, minSwingAtr: 0 }).detect({ series, atr });
  const structure = new StructureAnalyzer().detect({ series, swings });
  const ranges = new RangeDetector(RangeConfig.defaults()).detect({ series, atr });
  const zones = new ZoneDetector(ZoneConfig.defaults()).detect({
    series,
    atr,
    structure,
    ranges: RangeDetector.asZoneInputs(ranges, series.length - 1),
  }).zones;
  return new OrderFlowStateMachine().detect({ series, ranges, structure, zones });
}

describe('OrderFlowStateMachine – RIMC (§8)', () => {
  it('runs range → initiation → mitigation → continuation', () => {
    const result = orderFlow(seriesOf(RIMC));
    expect(result.phase).toBe('continuation');
    expect(result.cycles).toEqual([
      {
        rangeId: 'range:0-19',
        direction: 'up',
        initiationIndex: 22,
        zoneId: 'range:demand:0-21',
        zone: { top: 110, bottom: 100 },
        mitigationIndex: 26,
        continuationIndex: 29,
        failedAt: null,
        phase: 'continuation',
      },
    ]);
  });

  it('reports each phase as it happens', () => {
    const series = seriesOf(RIMC);
    expect(orderFlow(prefix(series, 21)).phase).toBe('range');
    expect(orderFlow(prefix(series, 23)).phase).toBe('initiation');
    expect(orderFlow(prefix(series, 27)).phase).toBe('mitigation');
    expect(orderFlow(prefix(series, 30)).phase).toBe('continuation');
    expect(orderFlow(seriesOf(legs([100, 120, 110, 130], 3))).phase).toBe('none');
  });

  it('fails when the zone is closed through before continuation', () => {
    const failed: Row[] = [...RIMC.slice(0, 27), [110, 111, 97, 98]];
    const result = orderFlow(seriesOf(failed));
    expect(result.phase).toBe('failed');
    expect(result.current).toMatchObject({
      mitigationIndex: 26,
      failedAt: 27,
      continuationIndex: null,
    });
  });

  it('a BOS before any pullback is not a continuation (still initiation)', () => {
    const noPullback: Row[] = [...RIMC.slice(0, 25), [119, 125, 119, 124], [124, 128, 123, 127]];
    expect(orderFlow(seriesOf(noPullback)).phase).toBe('initiation');
  });

  it('never repaints: a prefix sees the same cycles, with phases as of its end', () => {
    const series = seriesOf(RIMC);
    const full = orderFlow(series).cycles;
    for (let k = 1; k <= series.length; k++) {
      const seen = orderFlow(prefix(series, k)).cycles;
      const expected = full
        .filter((c) => c.initiationIndex < k)
        .map((c) => {
          const mitigationIndex =
            c.mitigationIndex !== null && c.mitigationIndex < k ? c.mitigationIndex : null;
          const continuationIndex =
            c.continuationIndex !== null && c.continuationIndex < k ? c.continuationIndex : null;
          const phase =
            continuationIndex !== null
              ? 'continuation'
              : mitigationIndex !== null
                ? 'mitigation'
                : 'initiation';
          return { ...c, mitigationIndex, continuationIndex, phase };
        });
      expect(seen).toEqual(expected);
    }
  });
});

describe('FractalOrderFlow (§8)', () => {
  const ltf = orderFlow(seriesOf(RIMC));

  it('confirms an LTF continuation whose zone sits inside the HTF/MTF POI', () => {
    expect(
      FractalOrderFlow.confirm(ltf, { kind: 'demand', top: 112, bottom: 95 })?.continuationIndex,
    ).toBe(29);
  });

  it('rejects the wrong direction, a POI elsewhere, or no continuation yet', () => {
    expect(FractalOrderFlow.confirm(ltf, { kind: 'supply', top: 112, bottom: 95 })).toBeNull();
    expect(FractalOrderFlow.confirm(ltf, { kind: 'demand', top: 140, bottom: 130 })).toBeNull();
    const early = orderFlow(prefix(seriesOf(RIMC), 27));
    expect(FractalOrderFlow.confirm(early, { kind: 'demand', top: 112, bottom: 95 })).toBeNull();
  });
});
