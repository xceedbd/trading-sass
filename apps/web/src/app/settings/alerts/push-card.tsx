'use client';

import type { NotificationSettingsDto } from '@app/shared';
import { Alert, Badge, Button, Card } from '@app/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { PushPermissionError, PushRegistrar } from '@/lib/notifications/push-registrar';
import { ALERT_SETTINGS_KEY } from './query-keys';

const BROWSER_PUSH_KEY = ['browser-push-subscription'] as const;

/** Browser push for this device: subscribe stores the subscription on the server. */
export function PushCard({ push }: { push: NotificationSettingsDto['push'] }) {
  const queryClient = useQueryClient();
  const [registrar] = useState(() => new PushRegistrar());
  const support = registrar.support();
  const here = useQuery({
    queryKey: BROWSER_PUSH_KEY,
    queryFn: async () => (await registrar.current()) !== null,
    enabled: support !== 'unsupported',
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: BROWSER_PUSH_KEY });
    await queryClient.invalidateQueries({ queryKey: ALERT_SETTINGS_KEY });
  };
  const subscribe = useMutation({
    mutationFn: async (publicKey: string) => {
      await api.notifications.subscribePush(await registrar.subscribe(publicKey));
    },
    onSuccess: refresh,
  });
  const unsubscribe = useMutation({
    mutationFn: async () => {
      const endpoint = await registrar.unsubscribe();
      if (endpoint !== null) await api.notifications.unsubscribePush(endpoint);
    },
    onSuccess: refresh,
  });
  const enabledHere = here.data === true;

  return (
    <Card className="flex flex-col gap-3" data-testid="push-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Browser notifications</h2>
        {enabledHere ? (
          <Badge tone="success">On in this browser</Badge>
        ) : (
          <Badge tone="neutral">Off in this browser</Badge>
        )}
      </div>
      <p className="text-sm text-text-muted" data-testid="push-device-count">
        Alerts go to{' '}
        {push.subscriptions === 1 ? '1 browser' : `${String(push.subscriptions)} browsers`}.
      </p>
      {push.publicKey === null ? (
        <p className="text-sm text-text-muted">Browser notifications are not available yet.</p>
      ) : support === 'unsupported' ? (
        <p className="text-sm text-text-muted">This browser does not support notifications.</p>
      ) : support === 'denied' ? (
        <Alert tone="error">
          Notifications are blocked for this site. Allow them in your browser settings.
        </Alert>
      ) : enabledHere ? (
        <Button
          variant="secondary"
          loading={unsubscribe.isPending}
          onClick={() => {
            unsubscribe.mutate();
          }}
        >
          Turn off in this browser
        </Button>
      ) : (
        <Button
          loading={subscribe.isPending || here.isPending}
          onClick={() => {
            if (push.publicKey !== null) subscribe.mutate(push.publicKey);
          }}
        >
          Turn on in this browser
        </Button>
      )}
      {subscribe.isError && (
        <Alert tone="error">
          {subscribe.error instanceof PushPermissionError
            ? subscribe.error.message
            : errorMessage(subscribe.error)}
        </Alert>
      )}
      {unsubscribe.isError && <Alert tone="error">{errorMessage(unsubscribe.error)}</Alert>}
    </Card>
  );
}
