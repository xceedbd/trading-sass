import type { CandleSeries } from '../core/candle.js';
import { AtrIndicator } from '../indicators/atr.js';
import { StructureAnalyzer } from '../structure/structure-analyzer.js';
import { SwingDetector } from '../structure/swing-detector.js';
import type { StructureResult } from '../structure/types.js';
import type { Row } from './fixtures.js';

/** Swing high 112@3, swing low 97@6, bearish pivot candle @7, impulse 8–9, BOS up @9. */
export const SINGLE_PIVOT: Row[] = [
  [100, 102, 99, 101],
  [101, 104, 100, 103],
  [103, 110, 102, 109],
  [109, 112, 107, 108],
  [108, 109, 104, 105],
  [105, 106, 100, 101],
  [101, 102, 97, 98],
  [100, 101, 97, 98],
  [98, 106, 98, 105],
  [105, 114, 104, 113],
  [113, 116, 111, 115],
  [115, 117, 113, 116],
];

/** Swing high 120@3, leg low 100@5, three small base candles 6–8, impulse 9–10, BOS up @10. */
export const MULTI_BASE: Row[] = [
  [100, 108, 99, 106],
  [106, 112, 104, 110],
  [110, 118, 109, 116],
  [116, 120, 112, 113],
  [113, 114, 106, 107],
  [107, 108, 100, 101],
  [101, 102, 100, 102],
  [102, 102, 100, 101],
  [101, 102, 100, 102],
  [102, 110, 102, 109],
  [109, 122, 108, 121],
  [121, 124, 119, 123],
  [123, 125, 121, 124],
];

/** Price-mirrors rows around `axis` (bullish ⇄ bearish). */
export const mirror = (rows: readonly Row[], axis = 200): Row[] =>
  rows.map(([o, h, l, c]) => [axis - o, axis - l, axis - h, axis - c]);

export const ATR_PERIOD = 3;

export function structureOf(
  series: CandleSeries,
  n = 2,
): { atr: (number | null)[]; structure: StructureResult } {
  const atr = [...new AtrIndicator(ATR_PERIOD).detect(series)];
  const swings = new SwingDetector({ n, minSwingAtr: 0 }).detect({ series, atr });
  return { atr, structure: new StructureAnalyzer().detect({ series, swings }) };
}
