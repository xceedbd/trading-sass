import type { Timeframe } from '@app/shared';

/** A closed candle with decimal-string prices (never floats). `time` = open time, UTC. */
export interface OhlcCandle {
  time: Date;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: number;
}

/** Emitted once per closed candle of every timeframe (input to the analysis queue). */
export interface CandleClosedEvent {
  symbolId: string;
  timeframe: Timeframe;
  /** Open time of the closed candle. */
  time: Date;
}

/** Where `candle.closed` events go (BullMQ analysis queue in production). */
export interface ICandleClosedPublisher {
  publish(events: readonly CandleClosedEvent[]): Promise<void>;
}
