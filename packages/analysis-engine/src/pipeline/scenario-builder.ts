import type { StyleTimeframes, Timeframe } from '@app/shared';
import type { EngineConfig } from '../config/engine-config.js';
import type { BiasVote } from '../structure/bias-voter.js';
import { PoiSelector } from '../zones/poi-selector.js';
import type { Zone } from '../zones/types.js';
import { LtfTriggerFinder, type LtfTrigger } from './ltf-trigger-finder.js';
import type { TimeframeAnalysis } from './timeframe-analyzer.js';
import type { Rejection, Scenario, TargetLevel } from './types.js';

export interface ScenarioInput {
  bias: BiasVote;
  timeframes: StyleTimeframes;
  analyses: ReadonlyMap<Timeframe, TimeframeAnalysis>;
  spreadPoints: number;
}

export type ScenarioOutcome = { scenario: Scenario } | { rejection: Rejection };

/**
 * Builds the primary scenario (DETECTION_RULES §11 steps 1–5):
 * POI on the structure timeframes, else the bias timeframes (lowest first),
 * chosen by `PoiSelector` in the dealing range; LTF confirmation on the
 * entry timeframes in order; entry at the zone edge or 50 %; stop loss
 * beyond the zone extreme / sweep wick + ATR buffer + spread; final target
 * at the nearest opposing liquidity pool, else the targeted swing.
 */
export class ScenarioBuilder {
  private readonly triggers: LtfTriggerFinder;

  constructor(private readonly config: EngineConfig) {
    this.triggers = new LtfTriggerFinder(config.signal.triggerMaxAgeBars);
  }

  build({ bias, timeframes, analyses, spreadPoints }: ScenarioInput): ScenarioOutcome {
    if (bias.bias === 'neutral') {
      return reject('NEUTRAL_BIAS', `Bias score ${String(bias.score)} is inside the neutral band`);
    }
    const present = (tfs: readonly Timeframe[]): TimeframeAnalysis[] =>
      tfs.flatMap((tf) => analyses.get(tf) ?? []);
    const entryTfs = present(timeframes.entry);
    if (entryTfs.length === 0) return reject('NO_DATA', 'No entry-timeframe candles');
    const poiTfs = present([...timeframes.structure, ...[...timeframes.bias].reverse()]);
    const targetTfs = present([...[...timeframes.bias].reverse()]);

    let poiFound = false;
    let noTarget = false;
    for (const poiTf of poiTfs) {
      if (!poiTf.dealingRange) continue;
      const poi = new PoiSelector().select(poiTf.zones.zones, bias.bias, poiTf.dealingRange);
      if (!poi) continue;
      poiFound = true;
      for (const ltf of entryTfs) {
        const trigger = this.triggers.find(poiTf, poi, ltf);
        if (!trigger) continue;
        const entry = this.entry(trigger.entryZone);
        const target = ScenarioBuilder.target(poi, entry, [poiTf, ...targetTfs]);
        if (!target) {
          noTarget = true;
          continue;
        }
        return {
          scenario: {
            direction: poi.kind === 'demand' ? 'BUY' : 'SELL',
            bias,
            poiTimeframe: poiTf.timeframe,
            poi,
            entryTimeframe: ltf.timeframe,
            touchIndex: trigger.touchIndex,
            trigger: trigger.event,
            entryZone: trigger.entryZone,
            sweep: trigger.sweep,
            entry,
            stopLoss: this.stopLoss(ltf, trigger, spreadPoints),
            target,
            invalidation: poi.kind === 'demand' ? poi.bottom : poi.top,
          },
        };
      }
    }
    if (!poiFound) return reject('NO_POI', `No valid ${bias.bias} POI in the dealing range`);
    if (noTarget) return reject('NO_TARGET', 'No opposing liquidity or swing beyond the entry');
    return reject('NO_TRIGGER', 'Waiting for an LTF reaction and CHoCH/BOS inside the POI');
  }

  /** Near edge of the zone, or its middle rounded away from the stop. */
  private entry(zone: Zone): number {
    const demand = zone.kind === 'demand';
    if (this.config.signal.entryMode === 'edge') return demand ? zone.top : zone.bottom;
    const sum = zone.top + zone.bottom;
    return demand ? Math.floor(sum / 2) : Math.ceil(sum / 2);
  }

  private stopLoss(ltf: TimeframeAnalysis, trigger: LtfTrigger, spreadPoints: number): number {
    const { entryZone, sweep } = trigger;
    const atr = ltf.structure.atr[ltf.series.length - 1] ?? 0;
    const buffer = Math.ceil(this.config.signal.slBufferAtr * atr) + spreadPoints;
    if (entryZone.kind === 'demand') {
      const wick = sweep ? ltf.series.at(sweep.index).low : entryZone.bottom;
      return Math.min(entryZone.bottom, wick) - buffer;
    }
    const wick = sweep ? ltf.series.at(sweep.index).high : entryZone.top;
    return Math.max(entryZone.top, wick) + buffer;
  }

  /** Nearest opposing liquidity beyond the entry (POI timeframe first), else the targeted swing. */
  private static target(
    poi: Zone,
    entry: number,
    tfs: readonly TimeframeAnalysis[],
  ): TargetLevel | null {
    const up = poi.kind === 'demand';
    const beyond = (price: number): boolean => (up ? price > entry : price < entry);
    for (const tf of tfs) {
      const pools = up ? tf.liquidity.buySide : tf.liquidity.sellSide;
      const pool = pools.find((p) => beyond(p.price));
      if (pool) {
        return {
          source: 'liquidity',
          timeframe: tf.timeframe,
          poolId: pool.poolId,
          price: pool.price,
        };
      }
      const targeted = tf.structure.external.targeted;
      if (targeted && beyond(targeted.price)) {
        return {
          source: 'structure',
          timeframe: tf.timeframe,
          poolId: null,
          price: targeted.price,
        };
      }
    }
    return null;
  }
}

function reject(code: Rejection['code'], message: string): ScenarioOutcome {
  return { rejection: { code, message } };
}
