import type { SignalDetailDto } from '@app/shared';

export interface ChartLevel {
  /** Decimal string from the API; converted to a number only for drawing. */
  price: string;
  title: string;
  color: string;
  dashed: boolean;
}

const COLORS = {
  entry: '#2563eb',
  zone: '#93c5fd',
  stop: '#dc2626',
  target: '#16a34a',
  poi: '#a855f7',
  liquidity: '#f59e0b',
};

/** Horizontal levels drawn on the signal chart (FR-21). */
export function chartLevels(signal: SignalDetailDto): ChartLevel[] {
  const levels: ChartLevel[] = [
    { price: signal.entryHigh, title: 'Zone top', color: COLORS.zone, dashed: true },
    { price: signal.entryLow, title: 'Zone bottom', color: COLORS.zone, dashed: true },
    { price: signal.entry, title: 'Entry', color: COLORS.entry, dashed: false },
    { price: signal.stopLoss, title: 'SL', color: COLORS.stop, dashed: false },
    { price: signal.takeProfit1, title: 'TP1 (1:2)', color: COLORS.target, dashed: true },
    { price: signal.takeProfitFinal, title: 'TP', color: COLORS.target, dashed: false },
  ];
  const { poi, target } = signal.overlays;
  if (poi) {
    levels.push(
      { price: poi.top, title: `${poi.timeframe} POI`, color: COLORS.poi, dashed: true },
      { price: poi.bottom, title: `${poi.timeframe} POI`, color: COLORS.poi, dashed: true },
    );
  }
  if (target) {
    const title = `${target.timeframe} ${target.source === 'liquidity' ? 'liquidity' : 'structure'}`;
    levels.push({ price: target.price, title, color: COLORS.liquidity, dashed: true });
  }
  return levels;
}
