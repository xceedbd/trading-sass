'use client';

import type { NotificationSettingsDto } from '@app/shared';
import { Alert, Badge, Button, Card } from '@app/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { ALERT_SETTINGS_KEY } from './query-keys';

/** Connect Telegram: opens the bot with a one-time start link (valid 15 minutes). */
export function TelegramCard({ telegram }: { telegram: NotificationSettingsDto['telegram'] }) {
  const queryClient = useQueryClient();
  const link = useMutation({ mutationFn: () => api.notifications.linkTelegram() });
  const unlink = useMutation({
    mutationFn: () => api.notifications.unlinkTelegram(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ALERT_SETTINGS_KEY }),
  });

  return (
    <Card className="flex flex-col gap-3" data-testid="telegram-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Telegram</h2>
        {telegram.linked ? (
          <Badge tone="success">Connected</Badge>
        ) : (
          <Badge tone="neutral">Not connected</Badge>
        )}
      </div>
      {!telegram.available ? (
        <p className="text-sm text-text-muted">Telegram alerts are not available yet.</p>
      ) : telegram.linked ? (
        <Button
          variant="secondary"
          loading={unlink.isPending}
          onClick={() => {
            unlink.mutate();
          }}
        >
          Disconnect Telegram
        </Button>
      ) : link.data ? (
        <div className="flex flex-col gap-2 text-sm">
          <a
            href={link.data.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-brand"
          >
            Open Telegram and press Start
          </a>
          <p className="text-text-muted">
            The link works once and expires in 15 minutes. Reload this page after you press Start.
          </p>
        </div>
      ) : (
        <Button
          loading={link.isPending}
          onClick={() => {
            link.mutate();
          }}
        >
          Connect Telegram
        </Button>
      )}
      {link.isError && <Alert tone="error">{errorMessage(link.error)}</Alert>}
      {unlink.isError && <Alert tone="error">{errorMessage(unlink.error)}</Alert>}
    </Card>
  );
}
