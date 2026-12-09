import type {
  BrokerAccountInfo,
  BrokerPrice,
  BrokerSymbolSpec,
  IBrokerGateway,
} from '@app/broker-gateway';
import { Prisma } from '@app/database';
import type { Direction, OrderType } from '@app/shared';
import { PositionSizer, type SizingResult } from '../position-sizer.js';
import { QuoteConverter } from '../quote-converter.js';

export interface PlanInput {
  gateway: IBrokerGateway;
  providerAccountId: string;
  brokerSymbol: string;
  /** Our canonical symbol name, for currency conversion pairs. */
  symbolName: string;
  direction: Direction;
  entry: string;
  stopLoss: string;
  riskPercent: string;
}

export type PlanSizing =
  | SizingResult
  /** No pair to convert the profit currency into the account currency. */
  | { ok: false; reason: 'NO_RATE' }
  /** Price is already beyond the stop loss: the setup is gone. */
  | { ok: false; reason: 'PAST_STOP' };

export interface TradePlan {
  info: BrokerAccountInfo;
  spec: BrokerSymbolSpec;
  price: BrokerPrice;
  /** MARKET once price has reached the entry, else LIMIT at the entry. */
  orderType: OrderType;
  /** Expected fill: the live ask/bid for MARKET, the entry for LIMIT. */
  fillAt: string;
  /** Current spread in points (10^-digits). */
  spreadPoints: number;
  sizing: PlanSizing;
}

/**
 * Reads the broker (account, symbol rules, price) and turns a signal's
 * levels into an order plan with a lot from the customer's risk %. Shared by
 * the manual ticket (API) and auto trading (worker), so both size alike.
 */
export class TradePlanner {
  async plan(input: PlanInput): Promise<TradePlan> {
    const { gateway, providerAccountId, brokerSymbol } = input;
    const [info, spec, price] = await Promise.all([
      gateway.getAccountInfo(providerAccountId),
      gateway.getSymbolSpec(providerAccountId, brokerSymbol),
      gateway.getPrice(providerAccountId, brokerSymbol),
    ]);
    const entry = new Prisma.Decimal(input.entry);
    const orderType = TradePlanner.orderType(input.direction, entry, price);
    const fillAt =
      orderType === 'MARKET'
        ? input.direction === 'BUY'
          ? price.ask
          : price.bid
        : entry.toFixed();
    const spreadPoints = new Prisma.Decimal(price.ask)
      .minus(price.bid)
      .times(new Prisma.Decimal(10).pow(spec.digits))
      .round()
      .toNumber();

    const stop = new Prisma.Decimal(input.stopLoss);
    const pastStop =
      input.direction === 'BUY'
        ? stop.greaterThanOrEqualTo(fillAt)
        : stop.lessThanOrEqualTo(fillAt);
    let sizing: PlanSizing;
    if (pastStop) {
      sizing = { ok: false, reason: 'PAST_STOP' };
    } else {
      const rate = await new QuoteConverter((symbol) =>
        gateway.getPrice(providerAccountId, symbol),
      ).rate({
        profitCurrency: spec.profitCurrency,
        accountCurrency: info.currency,
        symbolName: input.symbolName,
        brokerSymbol,
      });
      sizing =
        rate === null
          ? { ok: false, reason: 'NO_RATE' }
          : PositionSizer.size({
              balance: info.balance,
              riskPercent: input.riskPercent,
              entry: fillAt,
              stopLoss: input.stopLoss,
              contractSize: spec.contractSize,
              quoteToAccountRate: rate,
              lot: { minLot: spec.minVolume, maxLot: spec.maxVolume, lotStep: spec.volumeStep },
            });
    }
    return { info, spec, price, orderType, fillAt, spreadPoints, sizing };
  }

  /** MARKET once price has reached the entry (buy: ask ≤ entry; sell: bid ≥ entry), else LIMIT. */
  static orderType(direction: Direction, entry: Prisma.Decimal, price: BrokerPrice): OrderType {
    const reached =
      direction === 'BUY'
        ? entry.greaterThanOrEqualTo(price.ask)
        : entry.lessThanOrEqualTo(price.bid);
    return reached ? 'MARKET' : 'LIMIT';
  }

  /** Lot within the broker's min/max and on its step (never rounded for the customer). */
  static lotAllowed(lot: string, spec: BrokerSymbolSpec): boolean {
    const value = new Prisma.Decimal(lot);
    const step = new Prisma.Decimal(spec.volumeStep);
    return (
      step.greaterThan(0) &&
      value.mod(step).isZero() &&
      value.greaterThanOrEqualTo(spec.minVolume) &&
      value.lessThanOrEqualTo(spec.maxVolume)
    );
  }
}
