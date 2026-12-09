import { describe, expect, it } from 'vitest';
import { FvgDetector } from '../zones/fvg-detector.js';
import { noAtr, seriesOf, type Row } from './fixtures.js';
import { mirror } from './zone-fixtures.js';

const GAP_UP: Row[] = [
  [10, 12, 9, 11],
  [11, 20, 11, 19],
  [19, 22, 15, 21], // low 15 > high[0] 12 ⇒ gap 12…15
];

const detect = (rows: Row[], fillPct: 50 | 100 = 50, minAtr = 0) => {
  const series = seriesOf(rows);
  return new FvgDetector({ minAtr, fillPct }).detect({
    series,
    atr: minAtr === 0 ? noAtr(series) : series.bars.map(() => 2),
  });
};

describe('FvgDetector (§3 imbalance)', () => {
  it('finds a bullish gap between high[i-1] and low[i+1]', () => {
    expect(detect(GAP_UP)).toEqual([
      { kind: 'demand', index: 1, createdAt: 2, bottom: 12, top: 15, filledAt: null },
    ]);
  });

  it('finds a bearish gap (mirror)', () => {
    expect(detect(mirror(GAP_UP))).toEqual([
      { kind: 'supply', index: 1, createdAt: 2, bottom: 185, top: 188, filledAt: null },
    ]);
  });

  it('is filled when price trades through 50% (default) or 100% of it', () => {
    const rows: Row[] = [...GAP_UP, [21, 21, 14, 16], [16, 17, 13, 14], [14, 15, 11, 12]];
    expect(detect(rows, 50)[0]?.filledAt).toBe(4); // 15 − 13 = 2 ≥ 1.5
    expect(detect(rows, 100)[0]?.filledAt).toBe(5); // low 11 ≤ 12
  });

  it('ignores gaps smaller than minAtr × ATR', () => {
    expect(detect(GAP_UP, 50, 1.5)).toHaveLength(1); // 3 ≥ 1.5 × 2
    expect(detect(GAP_UP, 50, 2)).toHaveLength(0); // 3 < 2 × 2
  });

  it('finds nothing when candles overlap', () => {
    expect(
      detect([
        [10, 12, 9, 11],
        [11, 13, 10, 12],
        [12, 13, 11, 12],
      ]),
    ).toEqual([]);
  });
});
