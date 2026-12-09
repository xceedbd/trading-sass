export type SwingKind = 'high' | 'low';
/** Higher/lower/equal high or low compared with the previous swing of the same kind. */
export type SwingLabel = 'HH' | 'LH' | 'EH' | 'HL' | 'LL' | 'EL';
export type TrendState = 'bullish' | 'bearish' | 'ranging';
export type Direction = 'up' | 'down';

export interface SwingPoint {
  kind: SwingKind;
  /** Bar index of the swing extreme. */
  index: number;
  time: number;
  /** Price in points. */
  price: number;
  /** First bar at whose close the swing is known (fractal + significance). */
  confirmedAt: number;
  /** null for the first swing of its kind. */
  label: SwingLabel | null;
}

export type StructureEventType = 'BOS' | 'CHOCH';

export interface StructureEvent {
  type: StructureEventType;
  direction: Direction;
  /** Bar that broke the level. */
  index: number;
  time: number;
  /** The level that was broken. */
  broken: StructureLevel;
  /** Protected level after this event. */
  protected: StructureLevel;
}

/** A price level that structure logic tracks; `swing` when it is a confirmed swing. */
export interface StructureLevel {
  index: number;
  time: number;
  price: number;
  source: 'swing' | 'leg-extreme';
}

export interface StructureResult {
  trend: TrendState;
  /** Trend from the last two swing highs and lows (HH+HL / LH+LL), for reference. */
  swingTrend: TrendState;
  events: readonly StructureEvent[];
  /** Level whose break would be a CHoCH (HL in an uptrend, LH in a downtrend). */
  protected: StructureLevel | null;
  /** Level price is expected to run to next (latest unbroken swing in the trend direction). */
  targeted: StructureLevel | null;
  /** Consecutive BOS in the trend direction with an improving protected level. */
  staircaseCount: number;
  swings: readonly SwingPoint[];
}
