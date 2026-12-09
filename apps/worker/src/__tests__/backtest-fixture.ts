/** The engine's golden Day setup (analysis-engine signal-pipeline.test.ts), as DB candles. */
type Row = [number, number, number, number];

export const T0 = Date.UTC(2026, 0, 5);
const DAY = 86_400_000;
const M15 = 15 * 60_000;

const PIVOT: Row[] = [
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

function legs(waypoints: readonly number[], steps: number): Row[] {
  const rows: Row[] = [];
  let open = waypoints[0] ?? 0;
  for (let w = 1; w < waypoints.length; w++) {
    const from = waypoints[w - 1] ?? 0;
    const to = waypoints[w] ?? 0;
    for (let k = 1; k <= steps; k++) {
      const close = Math.round(from + ((to - from) * k) / steps);
      rows.push([open, Math.max(open, close), Math.min(open, close), close]);
      open = close;
    }
  }
  return rows;
}

export const D1_ROWS: Row[] = [
  ...PIVOT.map((r) => r.map((p) => p * 10) as Row),
  [1160, 1162, 1080, 1090],
  [1090, 1100, 1060, 1070],
];

/** Setup (sweep, CHoCH up), then a pullback that fills 102.2 and a rally through 117.0. */
export const M15_ROWS: Row[] = [
  ...legs([1090, 1050, 1070, 1030, 1045, 1015, 1035], 3),
  [1035, 1036, 1020, 1022],
  [1022, 1024, 998, 1018],
  [1018, 1026, 1016, 1025],
  ...legs([1025, 1060, 1045, 1052], 3),
  ...legs([1052, 1020, 1080, 1060, 1175], 4),
];

export const M15_START = T0 + D1_ROWS.length * DAY;
export const M15_END = M15_START + M15_ROWS.length * M15;

/** Points with 1 digit → decimal string ("102.2"). */
const price = (points: number): string => (points / 10).toFixed(1);

export const toCandles = (rows: readonly Row[], start: number, stepMs: number) =>
  rows.map(([o, h, l, c], i) => ({
    time: new Date(start + i * stepMs),
    open: price(o),
    high: price(h),
    low: price(l),
    close: price(c),
    volume: 100,
  }));

export const D1_CANDLES = toCandles(D1_ROWS, T0, DAY);
export const M15_CANDLES = toCandles(M15_ROWS, M15_START, M15);

/** Small-fixture engine params (the defaults need far more bars). */
export const TEST_ENGINE_PARAMS = {
  structure: {
    atrPeriod: 3,
    swingN: { HTF: 2, MTF: 2, LTF: 2 },
    minSwingAtr: 0,
    internalMinSwingAtr: 0,
  },
};
