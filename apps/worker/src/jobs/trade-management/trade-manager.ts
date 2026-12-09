import type {
  BrokerAccountInfo,
  BrokerPendingOrder,
  BrokerPosition,
  IBrokerGateway,
} from '@app/broker-gateway';
import type { IClock, Logger } from '@app/core';
import { Prisma } from '@app/database';
import type { PositionManager, SpecCache } from './position-manager.js';
import { TradeCloser } from './trade-closer.js';
import type {
  SyncAccount,
  SyncTrade,
  TradeManagementRepository,
} from './trade-management.repository.js';

export interface SweepResult {
  accounts: number;
  filled: number;
  adopted: number;
  cancelled: number;
  closed: number;
  partials: number;
  breakevens: number;
  errors: number;
}

export interface TradeManagerDeps {
  logger: Logger;
  clock: IClock;
  repo: TradeManagementRepository;
  gateway: IBrokerGateway;
  positions: PositionManager;
  closer: TradeCloser;
}

const OPEN_SIGNAL = new Set(['PENDING', 'TRIGGERED']);
/** Unconfirmed orders are looked for on the broker for this long. */
const ADOPT_WINDOW_MS = 24 * 60 * 60 * 1000;
/** Rows younger than this may still be in flight in OrderPlacer. */
const SETTLE_MS = 60 * 1000;

interface Terminal {
  positions: BrokerPosition[];
  orders: BrokerPendingOrder[];
}

/**
 * Trade sync (F-038), run on a schedule: for every account with live trades,
 * reads the broker's positions and orders once, then fills pending orders,
 * adopts unconfirmed ones, cancels auto orders of finished signals, applies
 * the 1:2 rule and records closes. One account failing never stops the rest.
 */
export class TradeManager {
  constructor(private readonly deps: TradeManagerDeps) {}

  async sweep(): Promise<SweepResult> {
    const result: SweepResult = {
      accounts: 0,
      filled: 0,
      adopted: 0,
      cancelled: 0,
      closed: 0,
      partials: 0,
      breakevens: 0,
      errors: 0,
    };
    const { since, settled } = this.window();
    for (const account of await this.deps.repo.accounts(since, settled)) {
      result.accounts += 1;
      try {
        await this.syncAccount(account, result);
      } catch (error) {
        result.errors += 1;
        this.deps.logger.warn(
          { err: error, accountId: account.id },
          'trade sync failed for account',
        );
      }
    }
    return result;
  }

  private window() {
    const now = this.deps.clock.now().getTime();
    return { since: new Date(now - ADOPT_WINDOW_MS), settled: new Date(now - SETTLE_MS) };
  }

  private async syncAccount(account: SyncAccount, result: SweepResult): Promise<void> {
    const { since, settled } = this.window();
    const trades = await this.deps.repo.trades(account.id, since, settled);
    if (trades.length === 0) return;
    const pid = account.providerAccountId;
    const terminal: Terminal = {
      positions: await this.deps.gateway.getPositions(pid),
      orders: await this.deps.gateway.getOrders(pid),
    };
    const specs: SpecCache = new Map();
    let info: Promise<BrokerAccountInfo> | null = null;
    const accountInfo = () => (info ??= this.deps.gateway.getAccountInfo(pid));
    for (const trade of trades) {
      try {
        await this.syncTrade(account, trade, terminal, specs, accountInfo, result);
      } catch (error) {
        result.errors += 1;
        this.deps.logger.warn({ err: error, tradeId: trade.id }, 'trade sync failed for trade');
      }
    }
  }

  private async syncTrade(
    account: SyncAccount,
    trade: SyncTrade,
    terminal: Terminal,
    specs: SpecCache,
    accountInfo: () => Promise<BrokerAccountInfo>,
    result: SweepResult,
  ): Promise<void> {
    const position = TradeManager.findPosition(trade, terminal.positions);
    const order = terminal.orders.find(
      (o) =>
        o.clientId === trade.id || (trade.brokerOrderId !== null && o.id === trade.brokerOrderId),
    );

    if (trade.status === 'QUEUED' || trade.status === 'FAILED') {
      if (position !== undefined) {
        if (await this.fill(trade, position, 'adopted')) result.adopted += 1;
      } else if (order !== undefined) {
        const adopted = await this.deps.repo.transition(
          trade.id,
          trade.status,
          { status: 'PENDING', brokerOrderId: order.id, errorMessage: null },
          [{ type: 'ORDER_PLACED', payload: { orderId: order.id, adopted: true } }],
        );
        if (adopted) result.adopted += 1;
      }
      return;
    }

    if (trade.status === 'PENDING') {
      if (position !== undefined) {
        if (!(await this.fill(trade, position, 'filled'))) return;
        result.filled += 1;
      } else if (order !== undefined) {
        if (await this.cancelStale(account, trade, order)) result.cancelled += 1;
        return;
      } else {
        // Gone without a position: filled and closed between sweeps, or cancelled/expired.
        const positionId = trade.brokerPositionId ?? trade.brokerOrderId;
        const deals =
          positionId === null
            ? []
            : await this.deps.gateway.getDealsByPosition(account.providerAccountId, positionId);
        const summary = deals.some((d) => d.entry === 'IN')
          ? TradeCloser.summarize(trade, deals)
          : null;
        if (summary !== null) {
          if (await this.deps.closer.close(trade, summary, accountInfo)) result.closed += 1;
        } else if (
          await this.deps.repo.transition(
            trade.id,
            'PENDING',
            { status: 'CANCELLED', remainingLot: 0 },
            [{ type: 'ORDER_CANCELLED', payload: { by: 'broker' } }],
          )
        ) {
          result.cancelled += 1;
        }
        return;
      }
    }

    if (position !== undefined) {
      const managed = await this.deps.positions.manage(account, trade, position, specs);
      if (managed.startsWith('partial')) result.partials += 1;
      if (managed.endsWith('breakeven')) result.breakevens += 1;
      return;
    }
    const positionId = trade.brokerPositionId ?? trade.brokerOrderId;
    if (positionId === null) return;
    const deals = await this.deps.gateway.getDealsByPosition(account.providerAccountId, positionId);
    const summary = TradeCloser.summarize(trade, deals);
    if (summary !== null && (await this.deps.closer.close(trade, summary, accountInfo))) {
      result.closed += 1;
    }
  }

  /** Our position: by client id (our trade id), else by the ids the broker gave us. */
  static findPosition(trade: SyncTrade, positions: readonly BrokerPosition[]) {
    return positions.find(
      (p) =>
        p.clientId === trade.id ||
        (trade.brokerPositionId !== null && p.id === trade.brokerPositionId) ||
        (trade.brokerOrderId !== null && p.id === trade.brokerOrderId),
    );
  }

  private async fill(trade: SyncTrade, position: BrokerPosition, how: 'filled' | 'adopted') {
    const ok = await this.deps.repo.transition(
      trade.id,
      trade.status,
      {
        status: 'OPEN',
        brokerPositionId: position.id,
        filledPrice: position.openPrice,
        openedAt: position.openedAt,
        errorMessage: null,
      },
      [
        {
          type: 'ORDER_FILLED',
          payload: { price: position.openPrice, positionId: position.id, how },
        },
      ],
    );
    if (ok) {
      trade.status = 'OPEN';
      trade.brokerPositionId = position.id;
      trade.filledPrice = new Prisma.Decimal(position.openPrice);
    }
    return ok;
  }

  /** Auto orders whose signal is over (expired, invalidated, hit) are cancelled; manual ones stay. */
  private async cancelStale(account: SyncAccount, trade: SyncTrade, order: BrokerPendingOrder) {
    const signal = trade.signal;
    if (trade.source !== 'AUTO' || signal === null) return false;
    const over =
      !OPEN_SIGNAL.has(signal.status) ||
      signal.expiresAt.getTime() <= this.deps.clock.now().getTime();
    if (!over) return false;
    await this.deps.gateway.cancelOrder(account.providerAccountId, order.id);
    return this.deps.repo.transition(
      trade.id,
      'PENDING',
      { status: 'CANCELLED', remainingLot: 0 },
      [{ type: 'ORDER_CANCELLED', payload: { by: 'signal', signalStatus: signal.status } }],
    );
  }
}
