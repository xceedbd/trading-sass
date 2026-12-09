'use client';

import type { NotificationSettingsDto } from '@app/shared';
import { Alert, Spinner } from '@app/ui';
import { useQuery } from '@tanstack/react-query';
import { RequireAuth } from '@/components/require-auth';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { browserTimeZone } from '@/lib/notifications/alert-form';
import { PreferencesForm } from './preferences-form';
import { PushCard } from './push-card';
import { ALERT_SETTINGS_KEY } from './query-keys';
import { TelegramCard } from './telegram-card';

export function AlertSettingsView() {
  return <RequireAuth>{() => <AlertSettingsLoader />}</RequireAuth>;
}

function AlertSettingsLoader() {
  const settings = useQuery({
    queryKey: ALERT_SETTINGS_KEY,
    queryFn: () => api.notifications.settings(),
  });
  if (settings.isPending) return <Spinner label="Loading alert settings" />;
  if (settings.isError) return <Alert tone="error">{errorMessage(settings.error)}</Alert>;
  return <AlertSettings settings={settings.data} timeZone={browserTimeZone()} />;
}

export function AlertSettings({
  settings,
  timeZone,
}: {
  settings: NotificationSettingsDto;
  timeZone: string;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <TelegramCard telegram={settings.telegram} />
        <PushCard push={settings.push} />
      </div>
      <PreferencesForm preferences={settings.preferences} timeZone={timeZone} />
    </div>
  );
}
