import type { BacktestMetrics, BacktestTrade, TradeOutcome } from './types.js';

const MONTH_MS = 30.4375 * 86_400_000;
const round = (value: number, places = 2): number => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};

/** Backtest statistics (DETECTION_RULES §14), in R multiples. */
export class MetricsCalculator {
  static compute(trades: readonly BacktestTrade[], from: number, to: number): BacktestMetrics {
    const byOutcome: Record<TradeOutcome, number> = {
      tp: 0,
      sl: 0,
      be: 0,
      end: 0,
      expired: 0,
    };
    trades.forEach((t) => (byOutcome[t.outcome] += 1));
    const filled = [...trades]
      .filter((t): t is BacktestTrade & { resultR: number; exitTime: number } => t.resultR !== null)
      .sort((a, b) => a.exitTime - b.exitTime);
    const results = filled.map((t) => t.resultR);
    const won = results.filter((r) => r > 0);
    const lost = results.filter((r) => r < 0);
    const totalR = results.reduce((sum, r) => sum + r, 0);
    const grossWon = won.reduce((s, r) => s + r, 0);
    const grossLost = -lost.reduce((s, r) => s + r, 0);

    let equity = 0;
    let peak = 0;
    let maxDrawdown = 0;
    for (const r of results) {
      equity += r;
      peak = Math.max(peak, equity);
      maxDrawdown = Math.max(maxDrawdown, peak - equity);
    }
    const n = filled.length;
    const months = Math.max((to - from) / MONTH_MS, 1 / 30);
    return {
      signals: trades.length,
      trades: n,
      wins: won.length,
      losses: lost.length,
      breakeven: n - won.length - lost.length,
      winRate: n === 0 ? 0 : round(won.length / n, 4),
      expectancyR: n === 0 ? 0 : round(totalR / n),
      totalR: round(totalR),
      profitFactor: grossLost === 0 ? null : round(grossWon / grossLost),
      maxDrawdownR: round(maxDrawdown),
      avgPlannedRR:
        n === 0 ? 0 : round(filled.reduce((s, t) => s + Number(t.signal.riskReward), 0) / n),
      tradesPerMonth: round(n / months),
      byOutcome,
    };
  }
}
