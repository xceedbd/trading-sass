'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { TradingStyle } from '@app/shared';
import { Alert, Button, TextField } from '@app/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { engineConfigsKey } from './query-keys';

const editorSchema = z.object({
  json: z.string().refine(
    (text) => {
      try {
        const value: unknown = JSON.parse(text);
        return typeof value === 'object' && value !== null && !Array.isArray(value);
      } catch {
        return false;
      }
    },
    { error: 'Settings must be a valid JSON object' },
  ),
  notes: z.string().trim().max(500),
});

/** JSON editor for one new version; the API checks every value with the engine. */
export function ConfigEditor({
  style,
  initial,
  onDone,
}: {
  style: TradingStyle;
  initial: Record<string, unknown>;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const jsonId = useId();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(editorSchema),
    defaultValues: { json: JSON.stringify(initial, null, 2), notes: '' },
  });

  const onSubmit = handleSubmit(async ({ json, notes }) => {
    setError(null);
    try {
      await api.engine.saveConfig({
        style,
        params: JSON.parse(json) as Record<string, unknown>,
        ...(notes === '' ? {} : { notes }),
      });
      await queryClient.invalidateQueries({ queryKey: engineConfigsKey(style) });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3" noValidate>
      {error !== null && <Alert tone="error">{error}</Alert>}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={jsonId} className="text-sm font-medium">
          Settings (JSON)
        </label>
        <textarea
          id={jsonId}
          rows={18}
          spellCheck={false}
          aria-invalid={errors.json !== undefined || undefined}
          className="rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs outline-none focus:border-brand"
          {...register('json')}
        />
        {errors.json?.message !== undefined && (
          <p className="text-xs text-sell">{errors.json.message}</p>
        )}
      </div>
      <TextField
        label="Notes"
        hint="What changed and why (optional)."
        error={errors.notes?.message}
        {...register('notes')}
      />
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>
          Save as new version
        </Button>
        <Button type="button" variant="secondary" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
