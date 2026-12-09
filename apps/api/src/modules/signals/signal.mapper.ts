import { Prisma, type Candle } from '@app/database';
import {
  TIMEFRAMES,
  type SignalAlertDto,
  type SignalCandleDto,
  type SignalDetailDto,
  type SignalOverlaysDto,
  type Timeframe,
} from '@app/shared';
import { z } from 'zod';
import type { SignalWithSymbol } from './signals.repository.js';

const confluencesSchema = z
  .array(z.object({ code: z.string(), label: z.string(), timeframe: z.string() }))
  .catch([]);
const timeframesSchema = z
  .object({
    bias: z.array(z.string()).default([]),
    structure: z.array(z.string()).default([]),
    entry: z.array(z.string()).default([]),
  })
  .catch({ bias: [], structure: [], entry: [] });
const timeframe = z.enum(TIMEFRAMES);
const snapshotSchema = z
  .object({
    scenario: z
      .object({
        poiTimeframe: timeframe,
        poi: z.object({ kind: z.string(), top: z.string(), bottom: z.string() }),
        entryTimeframe: timeframe,
        target: z.object({ source: z.string(), timeframe, price: z.string() }),
      })
      .partial()
      .nullable()
      .catch(null),
  })
  .partial()
  .catch({});

/** Builds the signal DTOs; prices keep the symbol's digits (decimal.js, no floats). */
export class SignalMapper {
  static price(value: Prisma.Decimal | string, digits: number): string {
    return new Prisma.Decimal(value).toFixed(digits, Prisma.Decimal.ROUND_HALF_UP);
  }

  static alert(s: SignalWithSymbol): SignalAlertDto {
    const p = (v: Prisma.Decimal) => SignalMapper.price(v, s.symbol.digits);
    return {
      id: s.id,
      symbol: s.symbol.name,
      digits: s.symbol.digits,
      style: s.style,
      direction: s.direction,
      status: s.status,
      entryLow: p(s.entryLow),
      entryHigh: p(s.entryHigh),
      entry: p(s.entry),
      stopLoss: p(s.stopLoss),
      takeProfit1: p(s.takeProfit1),
      takeProfitFinal: p(s.takeProfitFinal),
      riskReward: new Prisma.Decimal(s.riskReward).toFixed(2),
      confluenceCount: s.confluenceCount,
      expiresAt: s.expiresAt.toISOString(),
      createdAt: s.createdAt.toISOString(),
    };
  }

  /** The timeframe the signal was entered on: the snapshot's, else the finest listed entry TF. */
  static chartTimeframe(s: SignalWithSymbol): Timeframe {
    const snap = snapshotSchema.parse(s.analysisSnapshot);
    if (snap.scenario?.entryTimeframe) return snap.scenario.entryTimeframe;
    const entry = timeframesSchema.parse(s.timeframes).entry;
    const listed = TIMEFRAMES.filter((tf) => entry.includes(tf));
    return listed[0] ?? 'M15';
  }

  static overlays(s: SignalWithSymbol): SignalOverlaysDto {
    const scenario = snapshotSchema.parse(s.analysisSnapshot).scenario;
    const p = (v: string) => SignalMapper.price(v, s.symbol.digits);
    return {
      poi:
        scenario?.poi && scenario.poiTimeframe
          ? {
              kind: scenario.poi.kind,
              timeframe: scenario.poiTimeframe,
              top: p(scenario.poi.top),
              bottom: p(scenario.poi.bottom),
            }
          : null,
      target: scenario?.target
        ? {
            source: scenario.target.source,
            timeframe: scenario.target.timeframe,
            price: p(scenario.target.price),
          }
        : null,
    };
  }

  static detail(s: SignalWithSymbol): SignalDetailDto {
    return {
      ...SignalMapper.alert(s),
      score: s.score,
      confluences: confluencesSchema.parse(s.confluences),
      timeframes: timeframesSchema.parse(s.timeframes),
      chartTimeframe: SignalMapper.chartTimeframe(s),
      explanation: s.explanation,
      triggeredAt: s.triggeredAt?.toISOString() ?? null,
      closedAt: s.closedAt?.toISOString() ?? null,
      resultR: s.resultR === null ? null : new Prisma.Decimal(s.resultR).toFixed(2),
      overlays: SignalMapper.overlays(s),
    };
  }

  static candle(c: Candle, digits: number): SignalCandleDto {
    return {
      time: Math.floor(c.time.getTime() / 1000),
      open: SignalMapper.price(c.open, digits),
      high: SignalMapper.price(c.high, digits),
      low: SignalMapper.price(c.low, digits),
      close: SignalMapper.price(c.close, digits),
    };
  }
}
