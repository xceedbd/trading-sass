import type { StyleTimeframes, Timeframe } from '@app/shared';
import type { EngineConfig } from '../config/engine-config.js';
import { RiskRewardCalculator, type RiskReward } from './risk-reward-calculator.js';
import { TimeframeAnalyzer, type TimeframeAnalysis } from './timeframe-analyzer.js';
import type { Confluence, Rejection, Scenario, SignalCandidate } from './types.js';

export interface SignalBuilderInput {
  symbol: string;
  scenario: Scenario;
  confluences: readonly Confluence[];
  entryTf: TimeframeAnalysis;
  /** Timeframes that had data in this run. */
  timeframes: StyleTimeframes;
  spreadPoints: number;
  hasOpenSignal: boolean;
}

export type SignalBuild =
  | { signal: SignalCandidate; riskReward: RiskReward; rejections: [] }
  | { signal: null; riskReward: RiskReward; rejections: Rejection[] };

/**
 * Applies the signal filters (DETECTION_RULES §11) and formats the signal:
 * confluences ≥ `minConfluences` (owner: 3), RR to the final TP ≥
 * `minRiskReward` (owner: 3), spread ≤ `maxSpreadPoints`, and no open signal
 * on the same symbol and style. Every failed filter is reported.
 */
export class SignalBuilder {
  private readonly rr: RiskRewardCalculator;

  constructor(private readonly config: EngineConfig) {
    this.rr = new RiskRewardCalculator(config.signal.minRiskReward, config.tp1R);
  }

  build(input: SignalBuilderInput): SignalBuild {
    const { scenario, confluences, spreadPoints } = input;
    const { signal: params } = this.config;
    const riskReward = this.rr.calculate({
      direction: scenario.direction,
      entry: scenario.entry,
      stopLoss: scenario.stopLoss,
      takeProfit: scenario.target.price,
    });

    const rejections: Rejection[] = [];
    if (riskReward.risk <= 0) {
      rejections.push({ code: 'INVALID_RISK', message: 'Stop loss is not beyond the entry' });
    } else if (!riskReward.meetsMinimum) {
      rejections.push({
        code: 'LOW_RR',
        message: `RR ${riskReward.ratio} is below 1:${String(params.minRiskReward)}`,
      });
    }
    if (confluences.length < params.minConfluences) {
      rejections.push({
        code: 'LOW_CONFLUENCES',
        message: `${String(confluences.length)} confluences, need ${String(params.minConfluences)}`,
      });
    }
    if (params.maxSpreadPoints !== null && spreadPoints > params.maxSpreadPoints) {
      rejections.push({
        code: 'SPREAD_TOO_WIDE',
        message: `Spread ${String(spreadPoints)} > ${String(params.maxSpreadPoints)} points`,
      });
    }
    if (input.hasOpenSignal) {
      rejections.push({
        code: 'OPEN_SIGNAL',
        message: 'A signal is already open for this symbol and style',
      });
    }
    if (rejections.length > 0) return { signal: null, riskReward, rejections };
    return { signal: this.format(input, riskReward), riskReward, rejections: [] };
  }

  private format(input: SignalBuilderInput, riskReward: RiskReward): SignalCandidate {
    const { symbol, scenario, entryTf, timeframes } = input;
    const { scale } = entryTf.series;
    const price = (points: number): string => scale.toPrice(points);
    const lastIndex = entryTf.series.length - 1;
    const closedAt = TimeframeAnalyzer.closeTime(entryTf.series, lastIndex, entryTf.timeframe);
    const baseTime = entryTf.series.at(scenario.entryZone.baseStart).time;
    const list = (tfs: readonly Timeframe[]): Timeframe[] => [...tfs];
    return {
      symbol,
      style: this.config.style,
      configVersion: this.config.version,
      direction: scenario.direction,
      entryLow: price(scenario.entryZone.bottom),
      entryHigh: price(scenario.entryZone.top),
      entry: price(scenario.entry),
      stopLoss: price(scenario.stopLoss),
      takeProfit1: price(riskReward.takeProfit1),
      takeProfitFinal: price(scenario.target.price),
      riskReward: riskReward.ratio,
      score: scenario.poi.score,
      confluences: [...input.confluences],
      timeframes: {
        bias: list(timeframes.bias),
        structure: list(timeframes.structure),
        entry: list(timeframes.entry),
      },
      invalidation: price(scenario.invalidation),
      dedupeKey: [
        symbol,
        this.config.style,
        scenario.direction,
        entryTf.timeframe,
        String(baseTime),
      ].join('|'),
      createdAtBar: closedAt,
      expiresAt: closedAt + this.config.expiryMinutes * 60_000,
    };
  }
}
