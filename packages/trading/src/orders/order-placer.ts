import {
  BrokerTradeRejectedError,
  type IBrokerGateway,
  type PlaceOrderRequest,
} from '@app/broker-gateway';
import { AppError, ExternalServiceError, type IClock, type Logger } from '@app/core';
import type { Prisma, Trade } from '@app/database';
import type { TradeStore } from './trade-store.js';

/**
 * No clear answer from the broker. The order may or may not exist, so it is
 * not resent; the trade is stored as FAILED for the customer to check.
 */
export class OrderUnconfirmedError extends AppError {
  constructor(readonly tradeId: string) {
    super(
      'The broker did not confirm the order. Check your MT terminal before trying again.',
      502,
      { code: 'TRADE_UNCONFIRMED', details: { tradeId } },
    );
  }
}

export interface PlaceRequest {
  gateway: IBrokerGateway;
  providerAccountId: string;
  /** The row to store; `idempotencyKey` makes the whole call safe to repeat. */
  trade: Omit<Prisma.TradeUncheckedCreateInput, 'status'>;
  /** The order; `clientId` is set to the trade id. */
  order: Omit<PlaceOrderRequest, 'clientId'>;
}

export type PlaceOutcome =
  /** Sent now and accepted by the broker. */
  | { status: 'placed'; trade: Trade }
  /** The key was used before: nothing sent, the stored trade is returned as it is. */
  | { status: 'duplicate'; trade: Trade };

/**
 * Sends one order with an idempotent trade row (CLAUDE.md §4.10): the row is
 * stored QUEUED under its unique key **before** the order goes out, so a
 * double click, a retried request or a retried job finds it and sends
 * nothing. The broker's answer decides the row: accepted → PENDING/OPEN,
 * refused → REJECTED (error rethrown), unclear → FAILED (`OrderUnconfirmedError`).
 */
export class OrderPlacer {
  constructor(
    private readonly logger: Logger,
    private readonly clock: IClock,
    private readonly store: TradeStore,
  ) {}

  async place(request: PlaceRequest): Promise<PlaceOutcome> {
    const key = request.trade.idempotencyKey;
    const existing = await this.store.byIdempotencyKey(key);
    if (existing !== null) return { status: 'duplicate', trade: existing };

    let trade: Trade;
    try {
      trade = await this.store.createQueued(request.trade);
    } catch (error) {
      // Two identical requests at once: the loser gets the winner's row.
      const raced = await this.store.byIdempotencyKey(key);
      if (raced !== null) return { status: 'duplicate', trade: raced };
      throw error;
    }
    return { status: 'placed', trade: await this.send(request, trade) };
  }

  private async send(request: PlaceRequest, trade: Trade): Promise<Trade> {
    const { order } = request;
    try {
      const result = await request.gateway.placeOrder(request.providerAccountId, {
        ...order,
        clientId: trade.id,
      });
      const market = order.orderType === 'MARKET';
      const payload = { retcode: result.retcode, orderId: result.orderId };
      const placed = await this.store.markPlaced(trade.id, {
        status: market ? 'OPEN' : 'PENDING',
        brokerOrderId: result.orderId,
        brokerPositionId: result.positionId,
        openedAt: market ? this.clock.now() : null,
        events: market
          ? [
              { type: 'ORDER_PLACED', payload },
              { type: 'ORDER_FILLED', payload: { positionId: result.positionId } },
            ]
          : [{ type: 'ORDER_PLACED', payload }],
      });
      this.logger.info(
        { tradeId: trade.id, source: trade.source, retcode: result.retcode },
        'order placed',
      );
      return placed;
    } catch (error) {
      if (error instanceof BrokerTradeRejectedError) {
        await this.store.markRejected(trade.id, error.message, {
          retcode: error.retcode,
          code: error.retcodeName,
        });
        throw error;
      }
      if (OrderPlacer.definitelyNotPlaced(error)) {
        await this.store.markRejected(trade.id, error.message, { code: error.code });
        throw error;
      }
      this.logger.error({ tradeId: trade.id, err: error }, 'order unconfirmed');
      const unconfirmed = new OrderUnconfirmedError(trade.id);
      await this.store.markFailed(trade.id, unconfirmed.message);
      throw unconfirmed;
    }
  }

  /** A 4xx from the provider, or our own client-side check: no order exists. */
  private static definitelyNotPlaced(error: unknown): error is AppError {
    if (error instanceof ExternalServiceError) {
      const status = error.upstreamStatus;
      return status !== undefined && status >= 400 && status < 500;
    }
    return error instanceof AppError && error.statusCode < 500;
  }
}
