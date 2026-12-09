'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { symbolMapUpsertSchema, type SymbolWithMapsDto } from '@app/shared';
import { Alert, Button, TextField } from '@app/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { optionalNumber } from '@/lib/forms';
import { ADMIN_SYMBOLS_KEY } from './query-keys';

/** Per-broker-server names and lot rules. Saving the same server replaces its row. */
export function SymbolMapsEditor({ symbol }: { symbol: SymbolWithMapsDto }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ADMIN_SYMBOLS_KEY });
  const remove = useMutation({
    mutationFn: (mapId: string) => api.symbols.removeMap(symbol.id, mapId),
    onSuccess: refresh,
  });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(symbolMapUpsertSchema),
    defaultValues: { minLot: '0.01', maxLot: '100', lotStep: '0.01', stopsLevelPts: 0 },
  });

  const onSubmit = handleSubmit(async (dto) => {
    setError(null);
    try {
      await api.symbols.saveMap(symbol.id, dto);
      await refresh();
      reset();
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <div className="flex flex-col gap-4">
      {symbol.maps.length === 0 ? (
        <p className="text-sm text-text-muted">
          No broker-specific names. Brokers get “{symbol.name}” with 0.01 lot steps.
        </p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {symbol.maps.map((map) => (
            <li
              key={map.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
            >
              <span>
                <span className="font-medium">{map.brokerServer}</span> →{' '}
                <span className="font-mono">{map.brokerSymbol}</span>
                <span className="block text-xs text-text-muted">
                  lots {map.minLot}–{map.maxLot}, step {map.lotStep}, stops {map.stopsLevelPts} pts
                </span>
              </span>
              <Button
                variant="ghost"
                loading={remove.isPending && remove.variables === map.id}
                onClick={() => {
                  remove.mutate(map.id);
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {remove.isError && <Alert tone="error">{errorMessage(remove.error)}</Alert>}
      <form onSubmit={(e) => void onSubmit(e)} className="grid gap-3 sm:grid-cols-2" noValidate>
        {error !== null && (
          <Alert tone="error" className="sm:col-span-2">
            {error}
          </Alert>
        )}
        <TextField
          label="Broker server"
          placeholder="Exness-MT5Real8"
          error={errors.brokerServer?.message}
          {...register('brokerServer')}
        />
        <TextField
          label="Broker symbol"
          placeholder={`${symbol.name}m`}
          error={errors.brokerSymbol?.message}
          {...register('brokerSymbol')}
        />
        <TextField label="Min lot" error={errors.minLot?.message} {...register('minLot')} />
        <TextField label="Max lot" error={errors.maxLot?.message} {...register('maxLot')} />
        <TextField label="Lot step" error={errors.lotStep?.message} {...register('lotStep')} />
        <TextField
          label="Stops level (points)"
          inputMode="numeric"
          error={errors.stopsLevelPts?.message}
          {...register('stopsLevelPts', { setValueAs: optionalNumber })}
        />
        <div>
          <Button type="submit" variant="secondary" loading={isSubmitting}>
            Save broker name
          </Button>
        </div>
      </form>
    </div>
  );
}
