import type { CandleSeries } from '../core/candle.js';
import type { IDetector } from '../core/detector.js';
import { ZoneConfig } from '../config/zone-config.js';
import type { Bias } from '../structure/bias-voter.js';
import type { StructureEvent, StructureResult } from '../structure/types.js';
import { FvgDetector } from './fvg-detector.js';
import { PivotZoneBuilder, zoneId, type ZoneDraft } from './pivot-zone-builder.js';
import type { Fvg, PriceArea, RangeInput, SweepInput, Zone, ZoneRole } from './types.js';
import { zoneKindFor } from './types.js';
import { ZoneLifecycle } from './zone-lifecycle.js';
import { ZoneScorer } from './zone-scorer.js';

export interface ZoneDetectorInput {
  series: CandleSeries;
  atr: readonly (number | null)[];
  /** External structure of the same series (F-020). */
  structure: StructureResult;
  /** Ranges from the RangeDetector (F-023); optional until it exists. */
  ranges?: readonly RangeInput[];
  /** Liquidity sweeps from the LiquidityDetector (F-022), for scoring. */
  sweeps?: readonly SweepInput[];
  htfBias?: Bias | null;
  dealingRange?: PriceArea | null;
}

export interface ZoneDetection {
  zones: Zone[];
  fvgs: Fvg[];
}

/**
 * Supply & demand zones (DETECTION_RULES §3, §9) for one timeframe: pivot,
 * range, internal-range and FVG zones, their validity, breakers/flips,
 * extreme/decisional roles and the 0–100 quality score.
 */
export class ZoneDetector implements IDetector<ZoneDetectorInput, ZoneDetection> {
  readonly name = 'ZoneDetector';
  private readonly builder: PivotZoneBuilder;
  private readonly lifecycle: ZoneLifecycle;
  private readonly scorer: ZoneScorer;

  constructor(private readonly config: ZoneConfig = ZoneConfig.defaults()) {
    this.builder = new PivotZoneBuilder(config.params);
    this.lifecycle = new ZoneLifecycle(config.params.mitigationPct);
    this.scorer = new ZoneScorer(config.params);
  }

  detect(input: ZoneDetectorInput): ZoneDetection {
    const { series, atr, structure } = input;
    const { params } = this.config;
    const fvgs = new FvgDetector({ minAtr: params.fvgMinAtr, fillPct: params.fvgFillPct }).detect({
      series,
      atr,
    });

    const drafts = new Map<string, ZoneDraft>();
    const add = (draft: ZoneDraft): void => {
      if (!drafts.has(draft.id)) drafts.set(draft.id, draft);
    };
    for (const event of structure.events) {
      this.builder.build(series, atr, event, fvgs, input.ranges ?? []).forEach(add);
    }
    for (const gap of fvgs) {
      add({
        id: zoneId('fvg', gap.kind, gap.index - 1, gap.index + 1),
        kind: gap.kind,
        origin: 'fvg',
        top: gap.top,
        bottom: gap.bottom,
        baseStart: gap.index - 1,
        baseEnd: gap.index + 1,
        createdAt: gap.createdAt,
        eventIndex: null,
        leftFvg: false,
        flippedFrom: null,
      });
    }
    for (const draft of [...drafts.values()]) {
      const { invalidatedAt } = this.lifecycle.state(series, draft);
      if (invalidatedAt === null) continue;
      const breaker = this.lifecycle.breaker(draft, invalidatedAt, structure.events);
      if (breaker) add(breaker);
    }

    const roles = ZoneDetector.roles(structure);
    const context = {
      sweeps: input.sweeps ?? [],
      htfBias: input.htfBias ?? null,
      dealingRange: input.dealingRange ?? null,
    };
    const zones = [...drafts.values()].map((draft): Zone => {
      const state = this.lifecycle.state(series, draft);
      const role =
        draft.eventIndex === null || draft.kind !== roles.kind
          ? null
          : (roles.byEvent.get(draft.eventIndex) ?? null);
      const isPoi =
        state.status === 'fresh' || (state.status === 'tested' && state.tests <= params.maxTests);
      const zone = { ...draft, ...state, role, isPoi, score: 0 };
      return { ...zone, score: this.scorer.score(zone, context) };
    });
    zones.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    return { zones, fvgs };
  }

  /**
   * In the current trend run (since the last CHoCH, or the first event), the
   * zone of the first break is `extreme` (origin of the leg) and the zone of
   * the latest break is `decisional`.
   */
  private static roles(structure: StructureResult): {
    kind: Zone['kind'] | null;
    byEvent: Map<number, ZoneRole>;
  } {
    const byEvent = new Map<number, ZoneRole>();
    if (structure.trend === 'ranging') return { kind: null, byEvent };
    const direction = structure.trend === 'bullish' ? 'up' : 'down';
    const run: StructureEvent[] = [];
    for (const event of [...structure.events].reverse()) {
      if (event.direction !== direction) break;
      run.unshift(event);
      if (event.type === 'CHOCH') break;
    }
    const first = run[0];
    const last = run.at(-1);
    if (last) byEvent.set(last.index, 'decisional');
    if (first) byEvent.set(first.index, 'extreme');
    return { kind: zoneKindFor(direction), byEvent };
  }
}
