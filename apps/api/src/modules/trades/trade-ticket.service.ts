import type { BrokerPrice } from '@app/broker-gateway';
import { BaseService, inject, injectable, TOKENS, type Logger } from '@app/core';
import { Prisma, type PrismaClient } from '@app/database';
import type { OrderType, TradePreviewDto, TradePreviewQuery } from '@app/shared';
import {
  PositionSizer,
  QuoteConverter,
  RiskSettingsService,
  TradingRepository,
} from '@app/trading';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { AuthContext } from '../auth/index.js';
import { SignalsService } from '../signals/index.js';
import { TradeAccounts } from './trade-accounts.js';

/**
 * Pre-fills the trade ticket from a signal (FR-23): the broker's live price
 * decides MARKET (entry already reached) or LIMIT, and the lot comes from the
 * customer's risk % via `PositionSizer`. The customer may change anything.
 */
@injectable()
export class TradeTicketService extends BaseService {
  private readonly risk: RiskSettingsService;

  constructor(
    @inject(TOKENS.Logger) logger: Logger,
    @inject(API_TOKENS.Prisma) prisma: PrismaClient,
    private readonly signals: SignalsService,
    private readonly accounts: TradeAccounts,
  ) {
    super(logger);
    this.risk = new RiskSettingsService(new TradingRepository(prisma));
  }

  async preview(caller: AuthContext, query: TradePreviewQuery): Promise<TradePreviewDto> {
    const signal = await this.signals.visible(caller, query.signalId);
    const { account, providerAccountId, gateway } = await this.accounts.tradable(
      caller.userId,
      query.brokerAccountId,
    );
    const { row, brokerSymbol } = await this.accounts.symbol(signal.symbolId, account.server);
    const [info, spec, price, settings] = await Promise.all([
      gateway.getAccountInfo(providerAccountId),
      gateway.getSymbolSpec(providerAccountId, brokerSymbol),
      gateway.getPrice(providerAccountId, brokerSymbol),
      this.risk.get(caller.userId),
    ]);

    const entry = new Prisma.Decimal(signal.entry);
    const orderType = TradeTicketService.orderType(signal.direction, entry, price);
    const fillAt =
      orderType === 'MARKET'
        ? signal.direction === 'BUY'
          ? price.ask
          : price.bid
        : entry.toFixed();
    const rate = await new QuoteConverter((symbol) =>
      gateway.getPrice(providerAccountId, symbol),
    ).rate({
      profitCurrency: spec.profitCurrency,
      accountCurrency: info.currency,
      symbolName: row.name,
      brokerSymbol,
    });
    // Price already beyond the stop: the setup is gone, so no lot is suggested.
    const stop = new Prisma.Decimal(signal.stopLoss);
    const pastStop =
      signal.direction === 'BUY'
        ? stop.greaterThanOrEqualTo(fillAt)
        : stop.lessThanOrEqualTo(fillAt);
    const sized =
      rate === null
        ? null
        : pastStop
          ? ({ ok: false, reason: 'INVALID_INPUT' } as const)
          : PositionSizer.size({
              balance: info.balance,
              riskPercent: settings.riskPercent,
              entry: fillAt,
              stopLoss: signal.stopLoss,
              contractSize: spec.contractSize,
              quoteToAccountRate: rate,
              lot: { minLot: spec.minVolume, maxLot: spec.maxVolume, lotStep: spec.volumeStep },
            });

    return {
      signalId: signal.id,
      brokerAccountId: account.id,
      symbolId: signal.symbolId,
      symbol: row.name,
      brokerSymbol,
      digits: spec.digits,
      style: signal.style,
      direction: signal.direction,
      orderType,
      entry: new Prisma.Decimal(fillAt).toFixed(),
      stopLoss: new Prisma.Decimal(signal.stopLoss).toFixed(),
      takeProfit: new Prisma.Decimal(signal.takeProfitFinal).toFixed(),
      takeProfit1: new Prisma.Decimal(signal.takeProfit1).toFixed(),
      lot: sized?.ok === true ? sized.lot : null,
      lotUnavailable: sized === null ? 'NO_RATE' : sized.ok ? null : sized.reason,
      riskPercent: settings.riskPercent,
      riskAmount: sized?.ok === true ? sized.riskAmount : null,
      balance: info.balance,
      currency: info.currency,
      lotRules: { minLot: spec.minVolume, maxLot: spec.maxVolume, lotStep: spec.volumeStep },
      price: { bid: price.bid, ask: price.ask },
    };
  }

  /** MARKET once price has reached the entry (buy: ask ≤ entry; sell: bid ≥ entry), else LIMIT. */
  static orderType(
    direction: 'BUY' | 'SELL',
    entry: Prisma.Decimal,
    price: BrokerPrice,
  ): OrderType {
    const reached =
      direction === 'BUY'
        ? entry.greaterThanOrEqualTo(price.ask)
        : entry.lessThanOrEqualTo(price.bid);
    return reached ? 'MARKET' : 'LIMIT';
  }
}
