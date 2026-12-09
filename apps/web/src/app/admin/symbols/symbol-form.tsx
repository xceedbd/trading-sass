'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ASSET_CLASSES, symbolCreateSchema, type SymbolDto } from '@app/shared';
import { Alert, Button, SelectField, TextField } from '@app/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { optionalNumber, optionalText } from '@/lib/forms';
import { ADMIN_SYMBOLS_KEY } from './query-keys';

const ASSET_OPTIONS = ASSET_CLASSES.map((value) => ({ value, label: value }));

/** Create a symbol, or edit one (the name is fixed once created). */
export function SymbolForm({ symbol, onDone }: { symbol?: SymbolDto; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(symbolCreateSchema),
    defaultValues:
      symbol === undefined
        ? { assetClass: 'FX' as const, digits: 5, sortOrder: 0 }
        : {
            name: symbol.name,
            description: symbol.description ?? '',
            assetClass: symbol.assetClass,
            digits: symbol.digits,
            pipSize: symbol.pipSize,
            contractSize: symbol.contractSize,
            feedSymbol: symbol.feedSymbol,
            sortOrder: symbol.sortOrder,
          },
  });

  const onSubmit = handleSubmit(async ({ name, ...fields }) => {
    setError(null);
    try {
      if (symbol === undefined) await api.symbols.create({ name, ...fields });
      else
        await api.symbols.update(symbol.id, { ...fields, description: fields.description ?? null });
      await queryClient.invalidateQueries({ queryKey: ADMIN_SYMBOLS_KEY });
      onDone();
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
      <TextField
        label="Name"
        placeholder="XAUUSD"
        readOnly={symbol !== undefined}
        error={errors.name?.message}
        {...register('name')}
      />
      <SelectField label="Asset class" options={ASSET_OPTIONS} {...register('assetClass')} />
      <TextField
        label="Description"
        className="sm:col-span-2"
        error={errors.description?.message}
        {...register('description', { setValueAs: optionalText })}
      />
      <TextField
        label="Feed symbol"
        hint="Name on the data-feed account, e.g. XAUUSDm"
        error={errors.feedSymbol?.message}
        {...register('feedSymbol')}
      />
      <TextField
        label="Digits"
        inputMode="numeric"
        error={errors.digits?.message}
        {...register('digits', { setValueAs: optionalNumber })}
      />
      <TextField
        label="Pip size"
        placeholder="0.0001"
        error={errors.pipSize?.message}
        {...register('pipSize')}
      />
      <TextField
        label="Contract size"
        placeholder="100000"
        error={errors.contractSize?.message}
        {...register('contractSize')}
      />
      <TextField
        label="Sort order"
        inputMode="numeric"
        error={errors.sortOrder?.message}
        {...register('sortOrder', { setValueAs: optionalNumber })}
      />
      <div className="flex items-end">
        <Button type="submit" loading={isSubmitting}>
          {symbol === undefined ? 'Add symbol' : 'Save changes'}
        </Button>
      </div>
    </form>
  );
}
