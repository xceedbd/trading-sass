import { BrokerTradeRejectedError, type BrokerSymbolSpec } from '@app/broker-gateway';
import {
  AppError,
  BaseService,
  ExternalServiceError,
  inject,
  injectable,
  NotFoundError,
  TOKENS,
  ValidationError,
  type IClock,
  type Logger,
} from '@app/core';
import { Prisma } from '@app/database';
import type { ManualTradeDto, Paginated, TradeDto, TradeListQuery } from '@app/shared';
import type { AuthContext } from '../auth/index.js';
import { SignalsService } from '../signals/index.js';
import { TradeMapper } from './trade.mapper.js';
import { TradeAccounts, type TradableAccount } from './trade-accounts.js';
import { IdempotencyKeyConflictError, TradeUnconfirmedError } from './trades.errors.js';
import { TradesRepository, type TradeWithSymbol } from './trades.repository.js';

export interface PlaceResult {
  trade: TradeDto;
  /** False when the idempotency key was seen before and the stored trade is returned. */
  created: boolean;
}

/**
 * Manual trades (FR-23). The row is stored as QUEUED under the client's
 * idempotency key **before** the order goes out, so a double click or a
 * retried request returns the same trade and never sends a second order.
 * An unclear broker answer leaves the trade FAILED, not resent.
 */
@injectable()
export class TradesService extends BaseService {
  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(TOKENS.Clock) private readonly clock: IClock,
    private readonly repo: TradesRepository,
    private readonly signals: SignalsService,
    private readonly accounts: TradeAccounts,
  ) {
    super(logger);
  }

  async place(caller: AuthContext, dto: ManualTradeDto): Promise<PlaceResult> {
    const replay = await this.replay(caller.userId, dto.idempotencyKey);
    if (replay !== null) return replay;

    await this.assertEntitled(caller, dto);
    const tradable = await this.accounts.tradable(caller.userId, dto.brokerAccountId);
    const { brokerSymbol } = await this.accounts.symbol(dto.symbolId, tradable.account.server);
    const spec = await tradable.gateway.getSymbolSpec(tradable.providerAccountId, brokerSymbol);
    TradesService.assertLot(dto.lot, spec);

    let trade: TradeWithSymbol;
    try {
      trade = await this.repo.createQueued({
        userId: caller.userId,
        brokerAccountId: tradable.account.id,
        signalId: dto.signalId ?? null,
        symbolId: dto.symbolId,
        source: 'MANUAL',
        direction: dto.direction,
        orderType: dto.orderType,
        brokerSymbol,
        lot: dto.lot,
        remainingLot: dto.lot,
        requestedEntry: dto.entry,
        stopLoss: dto.stopLoss,
        takeProfit: dto.takeProfit,
        idempotencyKey: dto.idempotencyKey,
      });
    } catch (error) {
      // Two identical requests at once: the loser returns the winner's trade.
      const raced = await this.replay(caller.userId, dto.idempotencyKey);
      if (raced !== null) return raced;
      throw error;
    }
    return { trade: await this.send(tradable, trade, dto), created: true };
  }

  async list(userId: string, query: TradeListQuery): Promise<Paginated<TradeDto>> {
    const { items, total } = await this.repo.page(userId, query.page, query.pageSize);
    return {
      items: items.map((t) => TradeMapper.dto(t)),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }

  async get(userId: string, id: string): Promise<TradeDto> {
    const trade = await this.repo.findForUser(userId, id);
    if (trade === null) throw new NotFoundError('Trade');
    return TradeMapper.dto(trade);
  }

  private async send(
    { gateway, providerAccountId }: TradableAccount,
    trade: TradeWithSymbol,
    dto: ManualTradeDto,
  ): Promise<TradeDto> {
    try {
      const result = await gateway.placeOrder(providerAccountId, {
        clientId: trade.id,
        symbol: trade.brokerSymbol,
        direction: dto.direction,
        orderType: dto.orderType,
        volume: dto.lot,
        ...(dto.orderType === 'MARKET' ? {} : { openPrice: dto.entry }),
        stopLoss: dto.stopLoss,
        takeProfit: dto.takeProfit,
      });
      const market = dto.orderType === 'MARKET';
      const payload = { retcode: result.retcode, orderId: result.orderId };
      const placed = await this.repo.markPlaced(trade.id, {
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
      this.logger.info({ tradeId: trade.id, retcode: result.retcode }, 'manual order placed');
      return TradeMapper.dto(placed);
    } catch (error) {
      if (error instanceof BrokerTradeRejectedError) {
        await this.repo.markRejected(trade.id, error.message, {
          retcode: error.retcode,
          code: error.retcodeName,
        });
        throw error;
      }
      // A 4xx from the provider (or our own check) means no order was created.
      const definite =
        error instanceof ExternalServiceError
          ? error.upstreamStatus !== undefined &&
            error.upstreamStatus >= 400 &&
            error.upstreamStatus < 500
          : error instanceof AppError && error.statusCode < 500;
      if (definite && error instanceof AppError) {
        await this.repo.markRejected(trade.id, error.message, { code: error.code });
        throw error;
      }
      this.logger.error({ tradeId: trade.id, err: error }, 'manual order unconfirmed');
      await this.repo.markFailed(trade.id, new TradeUnconfirmedError(trade.id).message);
      throw new TradeUnconfirmedError(trade.id);
    }
  }

  private async replay(userId: string, key: string): Promise<PlaceResult | null> {
    const existing = await this.repo.byIdempotencyKey(key);
    if (existing === null) return null;
    if (existing.userId !== userId) throw new IdempotencyKeyConflictError();
    return { trade: TradeMapper.dto(existing), created: false };
  }

  /** From a visible signal of the same symbol, or a symbol the plan covers. */
  private async assertEntitled(caller: AuthContext, dto: ManualTradeDto): Promise<void> {
    if (dto.signalId !== undefined) {
      const signal = await this.signals.visible(caller, dto.signalId);
      if (signal.symbolId !== dto.symbolId) {
        throw new ValidationError('The symbol does not match the signal', [
          { path: 'symbolId', message: 'Must be the signal’s symbol' },
        ]);
      }
      return;
    }
    const scope = await this.signals.scope(caller);
    if (scope !== 'ALL' && !scope.some((p) => p.symbolId === dto.symbolId)) {
      throw new NotFoundError('Symbol');
    }
  }

  /** Lot within the broker's min/max and on its step (never rounded for the customer). */
  static assertLot(lot: string, spec: BrokerSymbolSpec): void {
    const value = new Prisma.Decimal(lot);
    const step = new Prisma.Decimal(spec.volumeStep);
    const min = new Prisma.Decimal(spec.minVolume);
    const max = new Prisma.Decimal(spec.maxVolume);
    const onStep = step.greaterThan(0) && value.mod(step).isZero();
    if (value.lessThan(min) || value.greaterThan(max) || !onStep) {
      throw new ValidationError(
        `Lot must be between ${min.toFixed()} and ${max.toFixed()} in steps of ${step.toFixed()}`,
        [{ path: 'lot', message: 'Not allowed by the broker' }],
      );
    }
  }
}
