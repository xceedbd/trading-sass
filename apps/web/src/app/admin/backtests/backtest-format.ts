/** The numbers of a finished run (backtester `BacktestMetrics`), read defensively. */
export interface RunMetrics {
  signals: number;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  expectancyR: number;
  totalR: number;
  profitFactor: number | null;
  maxDrawdownR: number;
  avgPlannedRR: number;
  tradesPerMonth: number;
}

const KEYS = [
  'signals',
  'trades',
  'wins',
  'losses',
  'winRate',
  'expectancyR',
  'totalR',
  'maxDrawdownR',
  'avgPlannedRR',
  'tradesPerMonth',
] as const;

export function readMetrics(value: unknown): RunMetrics | null {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Record<string, unknown>;
  if (!KEYS.every((k) => typeof m[k] === 'number')) return null;
  const pf = m['profitFactor'];
  return {
    ...(Object.fromEntries(KEYS.map((k) => [k, m[k]])) as Omit<RunMetrics, 'profitFactor'>),
    profitFactor: typeof pf === 'number' ? pf : null,
  };
}

/** "54.3%" from a 0–1 ratio. */
export const percent = (ratio: number): string => `${(ratio * 100).toFixed(1)}%`;

/** "+2.40R" / "-1.00R". */
export const rMultiple = (r: number): string => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`;

export const STATUS_TONE = {
  QUEUED: 'neutral',
  RUNNING: 'warning',
  DONE: 'success',
  FAILED: 'danger',
} as const;

export const statusTone = (status: string) =>
  status in STATUS_TONE ? STATUS_TONE[status as keyof typeof STATUS_TONE] : 'neutral';
