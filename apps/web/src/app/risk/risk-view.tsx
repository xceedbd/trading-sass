'use client';

import type { DailyRiskDto, RiskOverviewDto } from '@app/shared';
import { Alert, Badge, Card, Spinner } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { RiskForm } from './risk-form';

import { RISK_KEY } from './query-keys';

export function RiskView() {
  return <RequireAuth>{() => <RiskLoader />}</RequireAuth>;
}

function RiskLoader() {
  const risk = useQuery({ queryKey: RISK_KEY, queryFn: () => api.risk.overview() });
  if (risk.isPending) return <Spinner label="Loading risk settings" />;
  if (risk.isError) return <Alert tone="error">{errorMessage(risk.error)}</Alert>;
  return <Risk overview={risk.data} />;
}

export function Risk({ overview }: { overview: RiskOverviewDto }) {
  return (
    <div className="flex flex-col gap-6">
      {overview.autoTradingPaused && (
        <Alert tone="info">
          Auto trading is paused for everyone by the platform right now. Your settings are kept.
        </Alert>
      )}
      <Today today={overview.today} />
      <RiskForm settings={overview.settings} />
    </div>
  );
}

function Today({ today }: { today: DailyRiskDto | null }) {
  return (
    <Card>
      <section aria-label="Today" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">Today</h2>
          {today !== null &&
            (today.halted ? (
              <Badge tone="danger">Auto trading stopped for today</Badge>
            ) : (
              <Badge tone="success">Within your limit</Badge>
            ))}
        </div>
        {today === null ? (
          <p className="text-sm text-text-muted">
            No auto trades yet today. The day starts with your balance at the first auto trade.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Fact label="Trading day" value={today.tradingDay} />
              <Fact label="Starting balance" value={today.startingBalance} />
              <Fact label="Closed result" value={today.realizedPnl} />
              <Fact label="Stops at a loss of" value={today.lossLimit} />
            </dl>
            {today.halted && (
              <p className="text-sm text-text-muted">
                {today.haltReason ?? 'Daily loss limit reached'}. Auto trading resumes{' '}
                {new Intl.DateTimeFormat('en-GB', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(today.resumesAt))}
                .
              </p>
            )}
          </>
        )}
      </section>
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-text-muted">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
