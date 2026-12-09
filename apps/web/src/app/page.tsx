import { SIGNAL_RULES, TRADING_STYLES } from '@app/shared';
import { ApiStatus } from '@/components/api-status';
import { publicConfig } from '@/lib/config';

const STYLE_LABELS: Record<(typeof TRADING_STYLES)[number], string> = {
  SCALP: 'Scalping',
  DAY: 'Day trading',
  SWING: 'Swing trading',
};

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-10 px-6 py-16">
      <header className="flex items-center justify-between">
        <span className="text-lg font-semibold">{publicConfig.appName}</span>
        <ApiStatus />
      </header>

      <section className="flex flex-col gap-4">
        <h1 className="text-4xl font-bold tracking-tight">
          Smart-money signals with entry zone, entry, stop loss and take profit.
        </h1>
        <p className="max-w-2xl text-text-muted">
          Multi-timeframe market structure, supply &amp; demand, liquidity and Wyckoff analysis.
          Every signal needs at least {SIGNAL_RULES.minConfluences} confluences and a 1:
          {SIGNAL_RULES.minRiskReward} reward-to-risk. Trade manually or let it execute on your own
          MT4/MT5 account.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {TRADING_STYLES.map((style) => (
          <div key={style} className="rounded-xl border border-border bg-surface-raised p-5">
            <h2 className="font-medium">{STYLE_LABELS[style]}</h2>
          </div>
        ))}
      </section>
    </main>
  );
}
