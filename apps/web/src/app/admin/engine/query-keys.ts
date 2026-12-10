import type { TradingStyle } from '@app/shared';

export const engineConfigsKey = (style: TradingStyle) => ['admin', 'engine-configs', style];
