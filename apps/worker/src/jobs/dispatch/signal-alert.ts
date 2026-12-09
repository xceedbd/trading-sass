import { Prisma } from '@app/database';
import type { SignalAlertDto, TradingStyle } from '@app/shared';
import type { SignalToDispatch } from './dispatch.repository.js';

const STYLE_LABELS: Record<TradingStyle, string> = {
  SCALP: 'Scalping',
  DAY: 'Day trading',
  SWING: 'Swing',
};

/** Live payload and alert text for a new signal. Prices keep the symbol's digits. */
export class SignalAlert {
  static dto(signal: SignalToDispatch): SignalAlertDto {
    const price = (value: Prisma.Decimal) => SignalAlert.price(value, signal.symbol.digits);
    return {
      id: signal.id,
      symbol: signal.symbol.name,
      digits: signal.symbol.digits,
      style: signal.style,
      direction: signal.direction,
      status: signal.status,
      entryLow: price(signal.entryLow),
      entryHigh: price(signal.entryHigh),
      entry: price(signal.entry),
      stopLoss: price(signal.stopLoss),
      takeProfit1: price(signal.takeProfit1),
      takeProfitFinal: price(signal.takeProfitFinal),
      riskReward: new Prisma.Decimal(signal.riskReward).toFixed(2),
      confluenceCount: signal.confluenceCount,
      expiresAt: signal.expiresAt.toISOString(),
      createdAt: signal.createdAt.toISOString(),
    };
  }

  static title(dto: SignalAlertDto): string {
    return `${dto.symbol} ${dto.direction} · ${STYLE_LABELS[dto.style]}`;
  }

  /** Plain text; channels escape it themselves. */
  static body(dto: SignalAlertDto): string {
    return [
      `Entry ${dto.entry} (zone ${dto.entryLow} – ${dto.entryHigh})`,
      `SL ${dto.stopLoss}`,
      `TP1 ${dto.takeProfit1} · TP ${dto.takeProfitFinal}`,
      `RR 1:${dto.riskReward} · ${String(dto.confluenceCount)} confluences`,
    ].join('\n');
  }

  static price(value: Prisma.Decimal, digits: number): string {
    return new Prisma.Decimal(value).toFixed(digits, Prisma.Decimal.ROUND_HALF_UP);
  }
}
