'use client';

import { TRADING_STYLES, type EngineConfigDto, type TradingStyle } from '@app/shared';
import { Alert, Badge, Button, Card, Spinner } from '@app/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { ConfigEditor } from './config-editor';
import { engineConfigsKey } from './query-keys';

export function EngineAdmin() {
  return <RequireAuth role="ADMIN">{() => <Engine />}</RequireAuth>;
}

/** Where the editor starts from: a saved version or the built-in defaults. */
type Draft = { from: string; params: Record<string, unknown> } | null;

function Engine() {
  const [style, setStyle] = useState<TradingStyle>('DAY');
  const [draft, setDraft] = useState<Draft>(null);
  const [error, setError] = useState<string | null>(null);
  const configs = useQuery({
    queryKey: engineConfigsKey(style),
    queryFn: () => api.engine.configs(style),
  });

  const startFromDefaults = async () => {
    setError(null);
    try {
      setDraft({ from: 'the defaults', params: await api.engine.defaults(style) });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Style">
        {TRADING_STYLES.map((s) => (
          <Button
            key={s}
            variant={s === style ? 'primary' : 'secondary'}
            aria-pressed={s === style}
            onClick={() => {
              setStyle(s);
              setDraft(null);
            }}
          >
            {s.charAt(0) + s.slice(1).toLowerCase()}
          </Button>
        ))}
        <span className="flex-1" />
        <Button variant="secondary" onClick={() => void startFromDefaults()}>
          New from defaults
        </Button>
      </div>
      {error !== null && <Alert tone="error">{error}</Alert>}
      {draft !== null && (
        <Card>
          <h2 className="mb-1 text-lg font-semibold">New {style.toLowerCase()} version</h2>
          <p className="mb-4 text-sm text-text-muted">Starting from {draft.from}.</p>
          <ConfigEditor
            key={draft.from}
            style={style}
            initial={draft.params}
            onDone={() => {
              setDraft(null);
            }}
          />
        </Card>
      )}
      {configs.isPending ? (
        <Spinner label="Loading versions" />
      ) : configs.isError ? (
        <Alert tone="error">{errorMessage(configs.error)}</Alert>
      ) : configs.data.length === 0 ? (
        <p className="text-text-muted">No versions yet. Start one from the defaults.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {configs.data.map((c) => (
            <VersionCard
              key={c.id}
              config={c}
              onCopy={() => {
                setDraft({ from: `version ${String(c.version)}`, params: c.params });
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function VersionCard({ config, onCopy }: { config: EngineConfigDto; onCopy: () => void }) {
  const queryClient = useQueryClient();
  const [showParams, setShowParams] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activate = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.engine.activate(config.id);
      await queryClient.invalidateQueries({ queryKey: engineConfigsKey(config.style) });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <li>
      <Card data-testid={`version-${String(config.version)}`}>
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="font-semibold">Version {config.version}</h3>
          {config.isActive && <Badge tone="success">Active</Badge>}
          <span className="text-xs text-text-muted">
            {formatDate(config.createdAt)} · {config.signals} signals · {config.backtestRuns}{' '}
            backtests
          </span>
          <span className="flex-1" />
          <Button
            variant="secondary"
            onClick={() => {
              setShowParams((v) => !v);
            }}
          >
            {showParams ? 'Hide settings' : 'Settings'}
          </Button>
          <Button variant="secondary" onClick={onCopy}>
            Copy to new version
          </Button>
          {!config.isActive && (
            <Button
              variant={confirming ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() => {
                if (confirming) void activate();
                else setConfirming(true);
              }}
            >
              {confirming ? 'Confirm: make live' : 'Activate'}
            </Button>
          )}
        </div>
        {config.notes !== null && <p className="mt-2 text-sm">{config.notes}</p>}
        {error !== null && (
          <Alert tone="error" className="mt-2">
            {error}
          </Alert>
        )}
        {showParams && (
          <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-surface p-3 text-xs">
            {JSON.stringify(config.params, null, 2)}
          </pre>
        )}
      </Card>
    </li>
  );
}
