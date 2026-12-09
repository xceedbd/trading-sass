import type { Timeframe } from '@app/shared';
import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import { StructureConfig } from '../config/structure-config.js';
import { AtrIndicator } from '../indicators/atr.js';
import { StructureAnalyzer } from './structure-analyzer.js';
import { SwingDetector } from './swing-detector.js';
import type { StructureResult } from './types.js';

export interface MarketStructureInput {
  series: CandleSeries;
  timeframe: Timeframe;
}

export interface MarketStructure {
  timeframe: Timeframe;
  /** Swing (external) structure with the timeframe's fractal size. */
  external: StructureResult;
  /** Internal structure (`internalSwingN`) inside the current external leg. */
  internal: StructureResult;
  /** Bar where the current external leg starts (its protected level), internal analysis starts here. */
  legStartIndex: number;
  atr: readonly (number | null)[];
}

/** Runs ATR → swings → structure for external and internal levels of one timeframe. */
export class MarketStructureDetector implements IDetector<MarketStructureInput, MarketStructure> {
  readonly name = 'MarketStructureDetector';

  constructor(private readonly config: StructureConfig = StructureConfig.defaults()) {}

  detect({ series, timeframe }: MarketStructureInput): MarketStructure {
    const { params } = this.config;
    const atr = new AtrIndicator(params.atrPeriod).detect(series);
    const analyzer = new StructureAnalyzer({ breakBy: params.breakBy });

    const externalSwings = new SwingDetector({
      n: this.config.swingNFor(timeframe),
      minSwingAtr: params.minSwingAtr,
    }).detect({ series, atr });
    const external = analyzer.detect({ series, swings: externalSwings });

    const legStartIndex = external.protected?.index ?? 0;
    const internalSwings = new SwingDetector({
      n: params.internalSwingN,
      minSwingAtr: params.internalMinSwingAtr,
    }).detect({ series, atr, fromIndex: legStartIndex });
    const internal = analyzer.detect({ series, swings: internalSwings, fromIndex: legStartIndex });

    return { timeframe, external, internal, legStartIndex, atr };
  }
}
