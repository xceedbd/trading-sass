import { z } from 'zod';
import type {
  Direction,
  OrderType,
  TradeSource,
  TradeStatus,
  TradingStyle,
} from '../enums/index.js';
import { idSchema, paginationQuerySchema } from './common.js';

/** Pre-fill for the trade ticket: `GET /trades/preview?signalId=&brokerAccountId=`. */
export const tradePreviewQuerySchema = z.object({
  signalId: idSchema,
  brokerAccountId: idSchema,
});
export type TradePreviewQuery = z.output<typeof tradePreviewQuerySchema>;

export const tradeListQuerySchema = paginationQuerySchema;
export type TradeListQuery = z.output<typeof tradeListQuerySchema>;

/** Why no lot could be suggested; the customer can still type one. */
export const LOT_UNAVAILABLE_REASONS = [
  'BELOW_MIN_LOT',
  'NO_RATE',
  'PAST_STOP',
  'INVALID_INPUT',
] as const;
export type LotUnavailableReason = (typeof LOT_UNAVAILABLE_REASONS)[number];

export interface TradePreviewDto {
  signalId: string;
  brokerAccountId: string;
  symbolId: string;
  symbol: string;
  brokerSymbol: string;
  digits: number;
  style: TradingStyle;
  direction: Direction;
  /** MARKET when price is already at/through the entry, else LIMIT. */
  orderType: OrderType;
  entry: string;
  stopLoss: string;
  takeProfit: string;
  takeProfit1: string;
  /** Suggested lot from the customer's risk %; null with `lotUnavailable`. */
  lot: string | null;
  lotUnavailable: LotUnavailableReason | null;
  riskPercent: string;
  /** Money at risk with the suggested lot (account currency). */
  riskAmount: string | null;
  balance: string;
  currency: string;
  lotRules: { minLot: string; maxLot: string; lotStep: string };
  price: { bid: string; ask: string };
}

export interface TradeDto {
  id: string;
  brokerAccountId: string;
  signalId: string | null;
  symbolId: string;
  symbol: string;
  brokerSymbol: string;
  source: TradeSource;
  direction: Direction;
  orderType: OrderType;
  lot: string;
  remainingLot: string;
  requestedEntry: string;
  filledPrice: string | null;
  stopLoss: string;
  takeProfit: string;
  status: TradeStatus;
  /** Gross profit (decimal string) once closed; commission and swap separate. */
  profit: string | null;
  commission: string | null;
  swap: string | null;
  closePrice: string | null;
  /** When the SL was moved to break-even (after 1:2). */
  breakevenAt: string | null;
  errorMessage: string | null;
  createdAt: string;
  openedAt: string | null;
  closedAt: string | null;
}
