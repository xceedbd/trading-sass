/** Pure TypeScript SMC/Wyckoff detectors and signal builder (no I/O). */
export const PACKAGE_NAME = '@app/analysis-engine';

export * from './core/candle.js';
export * from './core/detector.js';
export * from './core/errors.js';
export * from './core/price-scale.js';
export * from './indicators/atr.js';
export * from './config/structure-config.js';
export * from './structure/types.js';
export * from './structure/swing-detector.js';
export * from './structure/structure-analyzer.js';
export * from './structure/market-structure-detector.js';
export * from './structure/bias-voter.js';
export * from './config/zone-config.js';
export * from './zones/types.js';
export * from './zones/fvg-detector.js';
export * from './zones/pivot-zone-builder.js';
export * from './zones/zone-lifecycle.js';
export * from './zones/zone-scorer.js';
export * from './zones/zone-detector.js';
export * from './zones/poi-selector.js';
export * from './config/liquidity-config.js';
export * from './liquidity/types.js';
export * from './liquidity/pool-tracker.js';
export * from './liquidity/equal-levels-finder.js';
export * from './liquidity/trendline-finder.js';
export * from './liquidity/liquidity-detector.js';
