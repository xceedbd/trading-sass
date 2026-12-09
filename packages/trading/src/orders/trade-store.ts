import type { Prisma, PrismaClient, Trade, TradeEventType, TradeStatus } from '@app/database';

/** Trades that still count against `maxOpenTrades`. */
export const LIVE_TRADE_STATUSES: readonly TradeStatus[] = [
  'QUEUED',
  'PENDING',
  'OPEN',
  'PARTIALLY_CLOSED',
];

export interface PlacedUpdate {
  status: 'OPEN' | 'PENDING';
  brokerOrderId: string | null;
  brokerPositionId: string | null;
  openedAt: Date | null;
  events: { type: TradeEventType; payload: Prisma.InputJsonValue }[];
}

/** Trade rows written while an order is sent (shared by API manual trades and auto trading). */
export class TradeStore {
  constructor(private readonly prisma: PrismaClient) {}

  byIdempotencyKey(key: string): Promise<Trade | null> {
    return this.prisma.trade.findUnique({ where: { idempotencyKey: key } });
  }

  createQueued(data: Prisma.TradeUncheckedCreateInput): Promise<Trade> {
    return this.prisma.trade.create({
      data: { initialStopLoss: data.stopLoss, ...data, status: 'QUEUED' },
    });
  }

  markPlaced(id: string, update: PlacedUpdate): Promise<Trade> {
    return this.prisma.trade.update({
      where: { id },
      data: {
        status: update.status,
        brokerOrderId: update.brokerOrderId,
        brokerPositionId: update.brokerPositionId,
        openedAt: update.openedAt,
        events: { create: update.events },
      },
    });
  }

  markRejected(id: string, message: string, payload: Prisma.InputJsonValue): Promise<Trade> {
    return this.prisma.trade.update({
      where: { id },
      data: {
        status: 'REJECTED',
        errorMessage: message,
        events: { create: { type: 'ORDER_REJECTED', payload } },
      },
    });
  }

  markFailed(id: string, message: string): Promise<Trade> {
    return this.prisma.trade.update({
      where: { id },
      data: { status: 'FAILED', errorMessage: message, events: { create: { type: 'ERROR' } } },
    });
  }

  countLive(userId: string): Promise<number> {
    return this.prisma.trade.count({
      where: { userId, status: { in: [...LIVE_TRADE_STATUSES] } },
    });
  }
}
