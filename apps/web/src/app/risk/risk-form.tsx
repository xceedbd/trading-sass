'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { riskSettingsSchema, TRADING_STYLES, type RiskSettingsDto } from '@app/shared';
import { Alert, Button, Card, CheckboxField, TextField } from '@app/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { optionalNumber } from '@/lib/forms';
import { RISK_KEY } from './query-keys';

const STYLE_LABELS: Record<(typeof TRADING_STYLES)[number], string> = {
  SCALP: 'Scalping',
  DAY: 'Day trading',
  SWING: 'Swing trading',
};

const toForm = (s: RiskSettingsDto) => ({
  ...s,
  maxSpreadPoints: s.maxSpreadPoints ?? undefined,
});

/** Risk per trade, daily loss limit and what auto trading may do (FR-25..27). */
export function RiskForm({ settings }: { settings: RiskSettingsDto }) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<{ ok: true } | { ok: false; message: string } | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(riskSettingsSchema), defaultValues: toForm(settings) });

  const onSubmit = handleSubmit(async (dto) => {
    setResult(null);
    try {
      const saved = await api.risk.save({ ...dto, maxSpreadPoints: dto.maxSpreadPoints ?? null });
      queryClient.setQueryData(RISK_KEY, saved);
      reset(toForm(saved.settings));
      setResult({ ok: true });
    } catch (e) {
      setResult({ ok: false, message: errorMessage(e) });
    }
  });

  return (
    <Card>
      <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-6" noValidate>
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-lg font-semibold">Limits</legend>
          <TextField
            label="Risk per trade (%)"
            inputMode="decimal"
            hint="Share of your balance lost if the stop loss is hit"
            error={errors.riskPercent?.message}
            {...register('riskPercent')}
          />
          <TextField
            label="Daily loss limit (%)"
            inputMode="decimal"
            hint="Auto trading stops for the day at this loss"
            error={errors.dailyLossLimitPct?.message}
            {...register('dailyLossLimitPct')}
          />
          <TextField
            label="Max open trades"
            inputMode="numeric"
            error={errors.maxOpenTrades?.message}
            {...register('maxOpenTrades', { setValueAs: optionalNumber })}
          />
          <TextField
            label="Max spread (points, optional)"
            inputMode="numeric"
            hint="Skip auto trades when the spread is wider"
            error={errors.maxSpreadPoints?.message}
            {...register('maxSpreadPoints', { setValueAs: optionalNumber })}
          />
        </fieldset>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-lg font-semibold">Auto trade these styles</legend>
          {TRADING_STYLES.map((style) => (
            <CheckboxField
              key={style}
              label={STYLE_LABELS[style]}
              value={style}
              {...register('autoTradeStyles')}
            />
          ))}
          {errors.autoTradeStyles?.message !== undefined && (
            <p className="text-sm text-sell">{errors.autoTradeStyles.message}</p>
          )}
        </fieldset>
        {result?.ok === true && <Alert tone="success">Risk settings saved.</Alert>}
        {result?.ok === false && <Alert tone="error">{result.message}</Alert>}
        <div>
          <Button type="submit" loading={isSubmitting}>
            Save risk settings
          </Button>
        </div>
      </form>
    </Card>
  );
}
