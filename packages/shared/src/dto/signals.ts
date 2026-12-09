import type { Direction, SignalStatus, TradingStyle } from '../enums/index.js';

/** Socket.IO events the API sends to signed-in users (F-032). */
export const LIVE_EVENTS = {
  /** Payload: `SignalAlertDto`. Only users entitled to the pair and style receive it. */
  SIGNAL_CREATED: 'signal.created',
} as const;
export type LiveEventName = (typeof LIVE_EVENTS)[keyof typeof LIVE_EVENTS];

/** A new signal as pushed live and shown in alerts. Prices are decimal strings. */
export interface SignalAlertDto {
  id: string;
  symbol: string;
  digits: number;
  style: TradingStyle;
  direction: Direction;
  status: SignalStatus;
  entryLow: string;
  entryHigh: string;
  entry: string;
  stopLoss: string;
  takeProfit1: string;
  takeProfitFinal: string;
  riskReward: string;
  confluenceCount: number;
  expiresAt: string;
  createdAt: string;
}
