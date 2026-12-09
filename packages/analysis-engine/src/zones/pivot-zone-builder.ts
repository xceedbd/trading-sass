import type { Bar, CandleSeries } from '../core/candle.js';
import type { ZoneParams } from '../config/zone-config.js';
import type { StructureEvent } from '../structure/types.js';
import {
  zoneKindFor,
  type Fvg,
  type PriceArea,
  type RangeInput,
  type Zone,
  type ZoneKind,
  type ZoneOrigin,
} from './types.js';

/** Zone fields decided at creation; lifecycle, role and score are added later. */
export type ZoneDraft = Pick<
  Zone,
  | 'id'
  | 'kind'
  | 'origin'
  | 'top'
  | 'bottom'
  | 'baseStart'
  | 'baseEnd'
  | 'createdAt'
  | 'eventIndex'
  | 'leftFvg'
  | 'flippedFrom'
>;

export const zoneId = (origin: ZoneOrigin, kind: ZoneKind, start: number, end: number): string =>
  `${origin}:${kind}:${String(start)}-${String(end)}`;

/**
 * Builds the zones a structure break leaves behind (DETECTION_RULES §3):
 *
 * - **Pivot, single candle:** the last opposite-colour candle before an
 *   impulse (net body move ≥ `impulseAtr × ATR` within ≤ `maxImpulseCandles`)
 *   inside the breaking leg.
 * - **Pivot, multi candle:** 2…`maxBaseCandles` small candles (range ≤
 *   `baseCandleMaxAtr × ATR`) right before the impulse; zone = their high/low.
 * - **Range / internal range:** a supplied range the leg started in, and its
 *   last `internalRangeCandles` candles.
 *
 * Zones are created at the close of the breaking bar.
 */
export class PivotZoneBuilder {
  constructor(private readonly params: ZoneParams) {}

  build(
    series: CandleSeries,
    atr: readonly (number | null)[],
    event: StructureEvent,
    fvgs: readonly Fvg[],
    ranges: readonly RangeInput[],
  ): ZoneDraft[] {
    const drafts: ZoneDraft[] = [];
    const pivot = this.pivot(series, atr, event, fvgs);
    if (pivot) drafts.push(pivot);
    drafts.push(...this.rangeZones(series, event, ranges));
    return drafts;
  }

  private pivot(
    series: CandleSeries,
    atr: readonly (number | null)[],
    event: StructureEvent,
    fvgs: readonly Fvg[],
  ): ZoneDraft | null {
    const { pivotMode } = this.params;
    const legStart = event.protected.index;
    const kind = zoneKindFor(event.direction);
    for (let start = event.index; start > legStart; start--) {
      if (!this.isImpulse(series, atr, start, event)) continue;
      const base = pivotMode === 'single' ? null : this.multiBase(series, atr, start - 1, legStart);
      const single =
        pivotMode !== 'multi' && this.isOpposite(series.at(start - 1), event.direction)
          ? start - 1
          : null;
      if (!base && single === null) continue;
      const [baseStart, baseEnd, area, origin]: [number, number, PriceArea, ZoneOrigin] = base
        ? [base[0], base[1], PivotZoneBuilder.extent(series, base[0], base[1]), 'pivot-multi']
        : [start - 1, start - 1, this.singleArea(series.at(start - 1), kind), 'pivot-single'];
      return {
        id: zoneId(origin, kind, baseStart, baseEnd),
        kind,
        origin,
        ...area,
        baseStart,
        baseEnd,
        createdAt: event.index,
        eventIndex: event.index,
        leftFvg: fvgs.some((g) => g.kind === kind && g.index >= start && g.index < event.index),
        flippedFrom: null,
      };
    }
    return null;
  }

  /** Net body move from `open[start]` reaches the threshold within maxImpulseCandles, by the break bar. */
  private isImpulse(
    series: CandleSeries,
    atr: readonly (number | null)[],
    start: number,
    event: StructureEvent,
  ): boolean {
    const open = series.at(start).open;
    const last = Math.min(start + this.params.maxImpulseCandles - 1, event.index);
    for (let j = start; j <= last; j++) {
      const atrJ = atr[j];
      if (atrJ === null || atrJ === undefined) continue;
      const move = event.direction === 'up' ? series.at(j).close - open : open - series.at(j).close;
      if (move > 0 && move >= this.params.impulseAtr * atrJ) return true;
    }
    return false;
  }

  /** [start, end] of 2…maxBaseCandles small candles ending at `end`, within the leg; else null. */
  private multiBase(
    series: CandleSeries,
    atr: readonly (number | null)[],
    end: number,
    legStart: number,
  ): [number, number] | null {
    let start = end + 1;
    while (start - 1 >= legStart && end - (start - 1) + 1 <= this.params.maxBaseCandles) {
      const bar = series.at(start - 1);
      const atrJ = atr[start - 1];
      if (
        atrJ === null ||
        atrJ === undefined ||
        bar.high - bar.low > this.params.baseCandleMaxAtr * atrJ
      )
        break;
      start--;
    }
    return end - start + 1 >= 2 ? [start, end] : null;
  }

  private isOpposite(bar: Bar, direction: StructureEvent['direction']): boolean {
    return direction === 'up' ? bar.close < bar.open : bar.close > bar.open;
  }

  private singleArea(bar: Bar, kind: ZoneKind): PriceArea {
    const bodyTop = Math.max(bar.open, bar.close);
    const bodyBottom = Math.min(bar.open, bar.close);
    switch (this.params.zoneBounds) {
      case 'wick':
        return { top: bar.high, bottom: bar.low };
      case 'body':
        return { top: bodyTop, bottom: bodyBottom };
      case 'bodyToWick':
        return kind === 'demand'
          ? { top: bodyTop, bottom: bar.low }
          : { top: bar.high, bottom: bodyBottom };
    }
  }

  private rangeZones(
    series: CandleSeries,
    event: StructureEvent,
    ranges: readonly RangeInput[],
  ): ZoneDraft[] {
    const legStart = event.protected.index;
    const kind = zoneKindFor(event.direction);
    const range = ranges.findLast(
      (r) => r.endIndex < event.index && r.startIndex <= legStart && legStart <= r.endIndex,
    );
    if (!range) return [];
    const innerStart = Math.max(
      range.startIndex,
      range.endIndex - this.params.internalRangeCandles + 1,
    );
    const common = {
      kind,
      createdAt: event.index,
      eventIndex: event.index,
      leftFvg: false,
      flippedFrom: null,
    };
    return [
      {
        ...common,
        id: zoneId('range', kind, range.startIndex, range.endIndex),
        origin: 'range',
        top: range.top,
        bottom: range.bottom,
        baseStart: range.startIndex,
        baseEnd: range.endIndex,
      },
      {
        ...common,
        id: zoneId('internal-range', kind, innerStart, range.endIndex),
        origin: 'internal-range',
        ...PivotZoneBuilder.extent(series, innerStart, range.endIndex),
        baseStart: innerStart,
        baseEnd: range.endIndex,
      },
    ];
  }

  private static extent(series: CandleSeries, start: number, end: number): PriceArea {
    let top = series.at(start).high;
    let bottom = series.at(start).low;
    for (let j = start + 1; j <= end; j++) {
      top = Math.max(top, series.at(j).high);
      bottom = Math.min(bottom, series.at(j).low);
    }
    return { top, bottom };
  }
}
