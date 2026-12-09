/**
 * Default data loaded by `pnpm db:seed`. Everything here is editable later in
 * the admin panel; values marked "proposed" still need owner confirmation
 * (docs/SPEC.md §7).
 */
import type { TradingStyle } from '../generated/prisma/client.js';

export const ALL_STYLES: TradingStyle[] = ['SCALP', 'DAY', 'SWING'];

export interface PlanSeed {
  code: string;
  name: string;
  description: string;
  priceUsd: string;
  maxSymbols: number;
  /** proposed: 1 / 2 / 3 (open question) */
  maxBrokerAccounts: number;
  sortOrder: number;
}

/** Owner-confirmed tiers: $49 / $99 / $199 for 5 / 10 / 15 symbols; all features in every tier. */
export const PLANS: PlanSeed[] = [
  {
    code: 'STARTER',
    name: 'Starter',
    description: 'Up to 5 symbols. Signals, manual and auto trading.',
    priceUsd: '49.00',
    maxSymbols: 5,
    maxBrokerAccounts: 1,
    sortOrder: 1,
  },
  {
    code: 'PRO',
    name: 'Pro',
    description: 'Up to 10 symbols. Signals, manual and auto trading.',
    priceUsd: '99.00',
    maxSymbols: 10,
    maxBrokerAccounts: 2,
    sortOrder: 2,
  },
  {
    code: 'ELITE',
    name: 'Elite',
    description: 'Up to 15 symbols. Signals, manual and auto trading.',
    priceUsd: '199.00',
    maxSymbols: 15,
    maxBrokerAccounts: 3,
    sortOrder: 3,
  },
];

export interface SymbolSeed {
  name: string;
  description: string;
  assetClass: 'FX' | 'METAL' | 'INDEX' | 'CRYPTO' | 'ENERGY';
  digits: number;
  pipSize: string;
  contractSize: string;
  /** Name on the Exness feed account (Standard accounts use the `m` suffix). */
  feedSymbol: string;
}

const fx = (name: string, description: string, jpy = false): SymbolSeed => ({
  name,
  description,
  assetClass: 'FX',
  digits: jpy ? 3 : 5,
  pipSize: jpy ? '0.01' : '0.0001',
  contractSize: '100000',
  feedSymbol: `${name}m`,
});

/** proposed launch list (15 = largest plan); owner to confirm. */
export const SYMBOLS: SymbolSeed[] = [
  {
    name: 'XAUUSD',
    description: 'Gold vs US Dollar',
    assetClass: 'METAL',
    digits: 3,
    pipSize: '0.1',
    contractSize: '100',
    feedSymbol: 'XAUUSDm',
  },
  {
    name: 'XAGUSD',
    description: 'Silver vs US Dollar',
    assetClass: 'METAL',
    digits: 3,
    pipSize: '0.01',
    contractSize: '5000',
    feedSymbol: 'XAGUSDm',
  },
  fx('EURUSD', 'Euro vs US Dollar'),
  fx('GBPUSD', 'British Pound vs US Dollar'),
  fx('USDJPY', 'US Dollar vs Japanese Yen', true),
  fx('AUDUSD', 'Australian Dollar vs US Dollar'),
  fx('USDCAD', 'US Dollar vs Canadian Dollar'),
  fx('USDCHF', 'US Dollar vs Swiss Franc'),
  fx('NZDUSD', 'New Zealand Dollar vs US Dollar'),
  fx('EURJPY', 'Euro vs Japanese Yen', true),
  fx('GBPJPY', 'British Pound vs Japanese Yen', true),
  fx('EURGBP', 'Euro vs British Pound'),
  {
    name: 'US30',
    description: 'Dow Jones 30 index',
    assetClass: 'INDEX',
    digits: 1,
    pipSize: '1',
    contractSize: '1',
    feedSymbol: 'US30m',
  },
  {
    name: 'USTEC',
    description: 'Nasdaq 100 index',
    assetClass: 'INDEX',
    digits: 1,
    pipSize: '1',
    contractSize: '1',
    feedSymbol: 'USTECm',
  },
  {
    name: 'BTCUSD',
    description: 'Bitcoin vs US Dollar',
    assetClass: 'CRYPTO',
    digits: 2,
    pipSize: '1',
    contractSize: '1',
    feedSymbol: 'BTCUSDm',
  },
];

/**
 * Engine configs v1, in the shape `EngineConfig.parse` (@app/analysis-engine)
 * reads: `{ structure, zone, liquidity, range, signal }`. Empty sections use
 * the engine defaults from docs/DETECTION_RULES.md. The owner rules are
 * written out so they are visible in the admin editor; the engine refuses
 * anything looser (≥ 3 confluences, RR ≥ 1:3; TP1 at 1:2 is fixed).
 */
const ENGINE_PARAMS = {
  structure: {},
  zone: {},
  liquidity: {},
  range: {},
  signal: { minConfluences: 3, minRiskReward: 3, entryMode: 'edge', slBufferAtr: 0.1 },
} as const;

export const ENGINE_CONFIGS: { style: TradingStyle; params: Record<string, unknown> }[] = [
  { style: 'SWING', params: ENGINE_PARAMS },
  { style: 'DAY', params: ENGINE_PARAMS },
  { style: 'SCALP', params: ENGINE_PARAMS },
];

/** Runtime settings (admin-editable). */
export const APP_SETTINGS: { key: string; value: unknown }[] = [
  { key: 'AUTO_TRADING_KILL_SWITCH', value: false },
  // Countries that may not subscribe (ISO alpha-2). US blocked at launch (docs/RESEARCH.md §8).
  { key: 'BLOCKED_COUNTRIES', value: ['US'] },
  { key: 'TRIAL', value: { enabled: false, days: 7, demoOnly: true } },
  {
    key: 'BILLING',
    value: { renewalReminderDays: 3, graceDays: 2, defaultPayCurrency: 'usdttrc20' },
  },
  {
    key: 'LEGAL_VERSIONS',
    value: {
      TERMS_OF_SERVICE: '0.1',
      RISK_DISCLOSURE: '0.1',
      PRIVACY_POLICY: '0.1',
      AUTO_TRADING: '0.1',
    },
  },
];
