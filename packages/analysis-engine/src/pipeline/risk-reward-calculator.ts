import { TRADE_MANAGEMENT } from '@app/shared';
import type { TradeDirection } from './types.js';

export interface RiskRewardInput {
  direction: TradeDirection;
  /** All in points. */
  entry: number;
  stopLoss: number;
  takeProfit: number;
}

export interface RiskReward {
  /** Points between entry and stop loss (> 0 for a valid trade). */
  risk: number;
  /** Points between entry and the final take profit. */
  reward: number;
  /** Partial-close level at `tp1R` × risk (owner rule: 1:2). */
  takeProfit1: number;
  /** Reward ÷ risk rounded down to 2 decimals, e.g. "3.25". */
  ratio: string;
  /** reward ≥ minRiskReward × risk (exact integer comparison). */
  meetsMinimum: boolean;
}

/**
 * Risk/reward maths in integer points (DETECTION_RULES §11–12). The ratio is
 * compared exactly (reward × 100 ≥ minRR × 100 × risk), never with floats.
 */
export class RiskRewardCalculator {
  constructor(
    private readonly minRiskReward: number,
    private readonly tp1R: number = TRADE_MANAGEMENT.partialCloseAtR,
  ) {}

  calculate({ direction, entry, stopLoss, takeProfit }: RiskRewardInput): RiskReward {
    const sign = direction === 'BUY' ? 1 : -1;
    const risk = (entry - stopLoss) * sign;
    const reward = (takeProfit - entry) * sign;
    if (risk <= 0) {
      return { risk, reward, takeProfit1: entry, ratio: '0.00', meetsMinimum: false };
    }
    const hundredths = Math.max(0, Math.floor((reward * 100) / risk));
    const ratio = `${String(Math.floor(hundredths / 100))}.${String(hundredths % 100).padStart(2, '0')}`;
    return {
      risk,
      reward,
      takeProfit1: entry + sign * Math.round(this.tp1R * risk),
      ratio,
      meetsMinimum: reward * 100 >= Math.round(this.minRiskReward * 100) * risk,
    };
  }
}
