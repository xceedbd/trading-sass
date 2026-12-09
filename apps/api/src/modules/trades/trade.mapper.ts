import { Prisma } from '@app/database';
import type { TradeDto } from '@app/shared';
import type { TradeWithSymbol } from './trades.repository.js';

const dec = (v: Prisma.Decimal | null): string | null =>
  v === null ? null : new Prisma.Decimal(v).toFixed();

export class TradeMapper {
  static dto(t: TradeWithSymbol): TradeDto {
    return {
      id: t.id,
      brokerAccountId: t.brokerAccountId,
      signalId: t.signalId,
      symbolId: t.symbolId,
      symbol: t.symbol.name,
      brokerSymbol: t.brokerSymbol,
      source: t.source,
      direction: t.direction,
      orderType: t.orderType,
      lot: new Prisma.Decimal(t.lot).toFixed(2),
      remainingLot: new Prisma.Decimal(t.remainingLot).toFixed(2),
      requestedEntry: new Prisma.Decimal(t.requestedEntry).toFixed(),
      filledPrice: dec(t.filledPrice),
      stopLoss: new Prisma.Decimal(t.stopLoss).toFixed(),
      takeProfit: new Prisma.Decimal(t.takeProfit).toFixed(),
      status: t.status,
      profit: dec(t.profit),
      commission: dec(t.commission),
      swap: dec(t.swap),
      closePrice: dec(t.closePrice),
      breakevenAt: t.breakevenAt?.toISOString() ?? null,
      errorMessage: t.errorMessage,
      createdAt: t.createdAt.toISOString(),
      openedAt: t.openedAt?.toISOString() ?? null,
      closedAt: t.closedAt?.toISOString() ?? null,
    };
  }
}
