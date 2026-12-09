'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { NotificationPreferencesDto } from '@app/shared';
import { Alert, Button, Card, CheckboxField, TextField } from '@app/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { alertFormSchema, toAlertForm, toPreferences } from '@/lib/notifications/alert-form';
import { ALERT_SETTINGS_KEY } from './query-keys';

const EVENTS = [
  { name: 'onNewSignal', label: 'New signals on my pairs' },
  { name: 'onTradeOpened', label: 'Trade opened' },
  { name: 'onTradeClosed', label: 'Trade closed' },
  { name: 'onRiskHalt', label: 'Daily loss limit reached (auto trading paused)' },
  { name: 'onBilling', label: 'Billing and subscription' },
] as const;

/** Which events alert me, on which channels, and when to stay quiet. */
export function PreferencesForm({
  preferences,
  timeZone,
}: {
  preferences: NotificationPreferencesDto;
  timeZone: string;
}) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<{ ok: true } | { ok: false; message: string } | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(alertFormSchema),
    defaultValues: toAlertForm(preferences, timeZone),
  });
  const quietEnabled = useWatch({ control, name: 'quietEnabled' });

  const onSubmit = handleSubmit(async (form) => {
    setResult(null);
    try {
      const saved = await api.notifications.savePreferences(toPreferences(form));
      reset(toAlertForm(saved, timeZone));
      await queryClient.invalidateQueries({ queryKey: ALERT_SETTINGS_KEY });
      setResult({ ok: true });
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e) });
    }
  });

  return (
    <Card>
      <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-6" noValidate>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-lg font-semibold">Channels</legend>
          <CheckboxField label="Send alerts to Telegram" {...register('telegramEnabled')} />
          <CheckboxField label="Send browser notifications" {...register('webPushEnabled')} />
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-lg font-semibold">Alert me about</legend>
          {EVENTS.map((event) => (
            <CheckboxField key={event.name} label={event.label} {...register(event.name)} />
          ))}
        </fieldset>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-lg font-semibold">Quiet hours</legend>
          <CheckboxField
            label="Mute Telegram and browser alerts during these hours (loss-limit alerts still arrive)"
            {...register('quietEnabled')}
          />
          {quietEnabled && (
            <div className="grid gap-3 sm:grid-cols-3">
              <TextField
                label="From"
                type="time"
                error={errors.quietFrom?.message}
                {...register('quietFrom')}
              />
              <TextField
                label="To"
                type="time"
                error={errors.quietTo?.message}
                {...register('quietTo')}
              />
              <TextField
                label="Time zone"
                hint="For example Asia/Dhaka"
                error={errors.quietTimezone?.message}
                {...register('quietTimezone')}
              />
            </div>
          )}
        </fieldset>
        {result?.ok === true && <Alert tone="success">Alert settings saved.</Alert>}
        {result?.ok === false && <Alert tone="error">{result.message}</Alert>}
        <div>
          <Button type="submit" loading={isSubmitting}>
            Save alert settings
          </Button>
        </div>
      </form>
    </Card>
  );
}
