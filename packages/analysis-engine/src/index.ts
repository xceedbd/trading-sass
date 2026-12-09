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
