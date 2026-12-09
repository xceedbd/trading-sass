import { BaseService, inject, injectable, TOKENS, type Logger } from '@app/core';
import { Prisma, type PrismaClient } from '@app/database';
import type { TradePreviewDto, TradePreviewQuery } from '@app/shared';
import { RiskSettingsService, TradePlanner, TradingRepository } from '@app/trading';
import { API_TOKENS } from '../../bootstrap/tokens.js';
import type { AuthContext } from '../auth/index.js';
import { SignalsService } from '../signals/index.js';
import { TradeAccounts } from './trade-accounts.js';

/**
 * Pre-fills the trade ticket from a signal (FR-23) with `TradePlanner`: the
 * broker's live price decides MARKET or LIMIT and the lot comes from the
 * customer's risk %. The customer may change anything before sending.
 */
@injectable()
export class TradeTicketService extends BaseService {
  private readonly risk: RiskSettingsService;
  private readonly planner = new TradePlanner();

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
    const settings = await this.risk.get(caller.userId);
    const plan = await this.planner.plan({
      gateway,
      providerAccountId,
      brokerSymbol,
      symbolName: row.name,
      direction: signal.direction,
      entry: new Prisma.Decimal(signal.entry).toFixed(),
      stopLoss: new Prisma.Decimal(signal.stopLoss).toFixed(),
      riskPercent: settings.riskPercent,
    });
    const { info, spec, price, sizing } = plan;

    return {
      signalId: signal.id,
      brokerAccountId: account.id,
      symbolId: signal.symbolId,
      symbol: row.name,
      brokerSymbol,
      digits: spec.digits,
      style: signal.style,
      direction: signal.direction,
      orderType: plan.orderType,
      entry: new Prisma.Decimal(plan.fillAt).toFixed(),
      stopLoss: new Prisma.Decimal(signal.stopLoss).toFixed(),
      takeProfit: new Prisma.Decimal(signal.takeProfitFinal).toFixed(),
      takeProfit1: new Prisma.Decimal(signal.takeProfit1).toFixed(),
      lot: sizing.ok ? sizing.lot : null,
      lotUnavailable: sizing.ok ? null : sizing.reason,
      riskPercent: settings.riskPercent,
      riskAmount: sizing.ok ? sizing.riskAmount : null,
      balance: info.balance,
      currency: info.currency,
      lotRules: { minLot: spec.minVolume, maxLot: spec.maxVolume, lotStep: spec.volumeStep },
      price: { bid: price.bid, ask: price.ask },
    };
  }
}
