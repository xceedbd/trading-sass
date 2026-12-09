import {
  BrokerTradeRejectedError,
  type BrokerPosition,
  type BrokerSymbolSpec,
  type IBrokerGateway,
} from '@app/broker-gateway';
import type { IClock, Logger } from '@app/core';
import { Prisma } from '@app/database';
import { TradeManagementPolicy } from '@app/trading';
import type {
  SyncAccount,
  SyncTrade,
  TradeManagementRepository,
} from './trade-management.repository.js';

export type ManageResult = 'none' | 'partial' | 'breakeven' | 'partial+breakeven' | 'error';

export interface PositionManagerDeps {
  logger: Logger;
  clock: IClock;
  repo: TradeManagementRepository;
  gateway: IBrokerGateway;
}

/** Per-sweep cache of symbol specs (one call per broker symbol per account). */
export type SpecCache = Map<string, Promise<BrokerSymbolSpec>>;

/**
 * Applies the 1:2 rule to one open position (DETECTION_RULES §12): stamps
 * TP1, closes 50% once (claimed in the DB first, so two sweeps can't both
 * close), then moves the SL to entry + spread.
 */
export class PositionManager {
  constructor(private readonly deps: PositionManagerDeps) {}

  async manage(
    account: SyncAccount,
    trade: SyncTrade,
    position: BrokerPosition,
    specs: SpecCache,
  ): Promise<ManageResult> {
    const { repo, gateway, clock } = this.deps;
    await this.syncVolume(trade, position);
    const managed = {
      direction: trade.direction,
      entry: (trade.filledPrice ?? new Prisma.Decimal(position.openPrice)).toFixed(),
      initialStopLoss: (trade.initialStopLoss ?? trade.stopLoss).toFixed(),
      lot: trade.lot.toFixed(),
      tp1Hit: trade.tp1HitAt !== null,
    };
    const cheap = TradeManagementPolicy.plan(managed, position, '0', {
      minVolume: '0',
      volumeStep: '1',
      tickSize: '1',
    });
    if (!cheap.tp1Reached) return 'none';
    if (trade.tp1HitAt === null) {
      await repo.stampOnce(trade.id, 'tp1HitAt', clock.now(), {}, null);
    }

    const pid = account.providerAccountId;
    const spec = await PositionManager.spec(gateway, pid, trade.brokerSymbol, specs);
    const price = await gateway.getPrice(pid, trade.brokerSymbol);
    const spread = new Prisma.Decimal(price.ask).minus(price.bid);
    const plan = TradeManagementPolicy.plan(
      managed,
      position,
      spread.isNegative() ? '0' : spread.toFixed(),
      { minVolume: spec.minVolume, volumeStep: spec.volumeStep, tickSize: spec.tickSize },
    );

    let partial = false;
    if (plan.closeVolume !== null && trade.status === 'OPEN') {
      partial = await this.closeHalf(account, trade, position, plan.closeVolume);
    }
    let breakeven = false;
    if (plan.stopLoss !== null) {
      breakeven = await this.moveStop(account, trade, position, plan.stopLoss, plan.partialSkipped);
    }
    if (partial && breakeven) return 'partial+breakeven';
    if (partial) return 'partial';
    return breakeven ? 'breakeven' : 'none';
  }

  /** A position smaller than our record was reduced on the broker (by us or the customer). */
  private async syncVolume(trade: SyncTrade, position: BrokerPosition): Promise<void> {
    const volume = new Prisma.Decimal(position.volume);
    if (!volume.lessThan(trade.remainingLot)) return;
    trade.remainingLot = volume;
    if (trade.status === 'OPEN') {
      await this.deps.repo.transition(
        trade.id,
        'OPEN',
        { status: 'PARTIALLY_CLOSED', remainingLot: volume },
        [{ type: 'PARTIAL_CLOSE', payload: { volume: position.volume, source: 'broker' } }],
      );
      trade.status = 'PARTIALLY_CLOSED';
    } else {
      await this.deps.repo.update(trade.id, { remainingLot: volume });
    }
  }

  private async closeHalf(
    account: SyncAccount,
    trade: SyncTrade,
    position: BrokerPosition,
    volume: string,
  ): Promise<boolean> {
    const { repo, gateway, logger } = this.deps;
    const remaining = trade.lot.minus(volume);
    // Claim first: only one sweep may send the close.
    const claimed = await repo.transition(
      trade.id,
      'OPEN',
      { status: 'PARTIALLY_CLOSED', remainingLot: remaining },
      [],
    );
    if (!claimed) return false;
    trade.status = 'PARTIALLY_CLOSED';
    try {
      await gateway.closePositionPartially(account.providerAccountId, {
        positionId: position.id,
        volume,
      });
    } catch (error) {
      if (error instanceof BrokerTradeRejectedError) {
        // Refused: release the claim so the next sweep tries again.
        await repo.transition(
          trade.id,
          'PARTIALLY_CLOSED',
          { status: 'OPEN', remainingLot: trade.lot },
          [{ type: 'ERROR', payload: { action: 'PARTIAL_CLOSE', retcode: error.retcode } }],
        );
        trade.status = 'OPEN';
        logger.warn({ tradeId: trade.id, retcode: error.retcode }, 'partial close refused');
        return false;
      }
      // Unclear answer: keep the claim (never close twice); the broker volume tells later.
      await repo.update(
        trade.id,
        {},
        { type: 'ERROR', payload: { action: 'PARTIAL_CLOSE', unconfirmed: true } },
      );
      logger.error({ err: error, tradeId: trade.id }, 'partial close unconfirmed');
      return false;
    }
    await repo.update(
      trade.id,
      {},
      {
        type: 'PARTIAL_CLOSE',
        payload: { volume, price: position.currentPrice, remaining: remaining.toFixed() },
      },
    );
    return true;
  }

  private async moveStop(
    account: SyncAccount,
    trade: SyncTrade,
    position: BrokerPosition,
    stopLoss: string,
    partialSkipped: boolean,
  ): Promise<boolean> {
    const { repo, gateway, logger, clock } = this.deps;
    try {
      await gateway.modifyPosition(account.providerAccountId, {
        positionId: position.id,
        stopLoss,
        takeProfit: position.takeProfit ?? trade.takeProfit.toFixed(),
      });
    } catch (error) {
      logger.warn({ err: error, tradeId: trade.id }, 'break-even stop not set; next sweep retries');
      return false;
    }
    const event = {
      type: 'MOVED_TO_BREAKEVEN' as const,
      payload: { stopLoss, from: position.stopLoss, partialSkipped },
    };
    const first = await repo.stampOnce(trade.id, 'breakevenAt', clock.now(), { stopLoss }, event);
    if (!first)
      await repo.update(trade.id, { stopLoss }, { type: 'SL_MODIFIED', payload: { stopLoss } });
    return true;
  }

  static spec(
    gateway: IBrokerGateway,
    providerAccountId: string,
    symbol: string,
    cache: SpecCache,
  ): Promise<BrokerSymbolSpec> {
    let spec = cache.get(symbol);
    if (spec === undefined) {
      spec = gateway.getSymbolSpec(providerAccountId, symbol);
      cache.set(symbol, spec);
    }
    return spec;
  }
}
