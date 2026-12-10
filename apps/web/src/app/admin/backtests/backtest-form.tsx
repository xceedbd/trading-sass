'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { BACKTEST_MAX_DAYS, TRADING_STYLES, type TradingStyle } from '@app/shared';
import { Alert, Button, CheckboxField, SelectField, TextField } from '@app/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

const DAY_MS = 86_400_000;
const day = z.iso.date({ error: 'Pick a date' });
const points = z.number({ error: 'Enter a whole number' }).int().min(0).max(100_000);

/** Form shape (dates as yyyy-mm-dd, read as UTC midnight); the API re-checks everything. */
const formSchema = z
  .object({
    style: z.enum(TRADING_STYLES),
    /** '' = the style's active version. */
    engineConfigId: z.string(),
    symbolIds: z.array(z.string()).min(1, { error: 'Pick at least one symbol' }).max(20),
    from: day,
    to: day,
    spreadPoints: points,
    commissionPoints: points,
    lookbackBars: z.number({ error: 'Enter a whole number' }).int().min(50).max(2_000),
  })
  .refine((v) => v.to > v.from, { error: 'End must be after start', path: ['to'] })
  .refine((v) => Date.parse(v.to) - Date.parse(v.from) <= BACKTEST_MAX_DAYS * DAY_MS, {
    error: `At most ${String(BACKTEST_MAX_DAYS)} days`,
    path: ['to'],
  });

const STYLE_OPTIONS = TRADING_STYLES.map((s) => ({ value: s, label: s.toLowerCase() }));

export function BacktestForm({ onStarted }: { onStarted: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: {
      style: 'DAY' as TradingStyle,
      engineConfigId: '',
      symbolIds: [] as string[],
      from: '',
      to: '',
      spreadPoints: 0,
      commissionPoints: 0,
      lookbackBars: 300,
    },
  });
  const style = useWatch({ control, name: 'style' });
  const symbols = useQuery({
    queryKey: ['admin', 'symbols'],
    queryFn: () => api.symbols.listAll(),
  });
  const configs = useQuery({
    queryKey: ['admin', 'engine-configs', style],
    queryFn: () => api.engine.configs(style),
  });
  const versionOptions = [
    { value: '', label: 'Active version' },
    ...(configs.data ?? []).map((c) => ({
      value: c.id,
      label: `Version ${String(c.version)}${c.isActive ? ' (active)' : ''}`,
    })),
  ];

  const onSubmit = handleSubmit(async ({ engineConfigId, from, to, ...rest }) => {
    setError(null);
    try {
      await api.engine.startBacktest({
        ...rest,
        ...(engineConfigId === '' ? {} : { engineConfigId }),
        from: `${from}T00:00:00.000Z`,
        to: `${to}T00:00:00.000Z`,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'backtests'] });
      onStarted();
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="grid gap-3 sm:grid-cols-2" noValidate>
      {error !== null && (
        <Alert tone="error" className="sm:col-span-2">
          {error}
        </Alert>
      )}
      <SelectField
        label="Style"
        options={STYLE_OPTIONS}
        {...register('style', {
          onChange: () => {
            setValue('engineConfigId', '');
          },
        })}
      />
      <SelectField
        label="Engine version"
        options={versionOptions}
        {...register('engineConfigId')}
      />
      <fieldset className="flex flex-col gap-2 sm:col-span-2">
        <legend className="mb-1 text-sm font-medium">Symbols</legend>
        <div className="flex flex-wrap gap-4">
          {(symbols.data ?? []).map((s) => (
            <CheckboxField key={s.id} label={s.name} value={s.id} {...register('symbolIds')} />
          ))}
        </div>
        {errors.symbolIds?.message !== undefined && (
          <p className="text-xs text-sell">{errors.symbolIds.message}</p>
        )}
      </fieldset>
      <TextField label="From" type="date" error={errors.from?.message} {...register('from')} />
      <TextField
        label="To"
        type="date"
        hint="Up to, not including, this day (UTC)."
        error={errors.to?.message}
        {...register('to')}
      />
      <TextField
        label="Spread (points)"
        type="number"
        error={errors.spreadPoints?.message}
        {...register('spreadPoints', { valueAsNumber: true })}
      />
      <TextField
        label="Commission (points)"
        type="number"
        error={errors.commissionPoints?.message}
        {...register('commissionPoints', { valueAsNumber: true })}
      />
      <TextField
        label="Lookback bars"
        type="number"
        hint="Bars per timeframe the engine sees (live uses 300)."
        error={errors.lookbackBars?.message}
        {...register('lookbackBars', { valueAsNumber: true })}
      />
      <div className="sm:col-span-2">
        <Button type="submit" disabled={isSubmitting}>
          Start backtest
        </Button>
      </div>
    </form>
  );
}
