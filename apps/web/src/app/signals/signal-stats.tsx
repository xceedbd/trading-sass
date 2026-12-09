import type { SignalStatsDto } from '@app/shared';
import { Card } from '@app/ui';

/** Result tiles above the list (FR-22). */
export function SignalStats({ stats }: { stats: SignalStatsDto }) {
  const tiles = [
    { label: 'Open signals', value: String(stats.open) },
    { label: 'Win rate', value: stats.winRate === null ? '—' : `${stats.winRate}%` },
    { label: 'Total result', value: `${stats.totalR}R` },
    {
      label: 'Closed',
      value: `${String(stats.wins)}W · ${String(stats.losses)}L · ${String(stats.breakeven)}BE`,
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-4" data-testid="signal-stats">
      {tiles.map((tile) => (
        <Card key={tile.label} className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">{tile.label}</span>
          <span className="text-xl font-semibold">{tile.value}</span>
        </Card>
      ))}
    </div>
  );
}
