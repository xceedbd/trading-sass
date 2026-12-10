'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { adminUserStatusSchema, type AdminUserDto } from '@app/shared';
import { Alert, Button, TextField } from '@app/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';

/** Suspend (with the consequences spelled out) or reactivate one user, with a reason. */
export function UserStatusForm({ user, onDone }: { user: AdminUserDto; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const suspending = user.status !== 'SUSPENDED';
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(adminUserStatusSchema),
    defaultValues: {
      status: suspending ? ('SUSPENDED' as const) : ('ACTIVE' as const),
      reason: '',
    },
  });

  const onSubmit = handleSubmit(async (dto) => {
    setError(null);
    try {
      await api.admin.setStatus(user.id, dto);
      await queryClient.invalidateQueries({ queryKey: ['admin'] });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3" noValidate>
      {error !== null && <Alert tone="error">{error}</Alert>}
      <p className="text-sm text-text-muted">
        {suspending
          ? `Suspending signs ${user.email} out on every device and turns auto trading off on all their accounts. Positions already open stay with their broker.`
          : `Reactivating lets ${user.email} sign in again. Auto trading stays off until they turn it back on.`}
      </p>
      <TextField
        label="Reason"
        hint="Kept in the audit log."
        error={errors.reason?.message}
        {...register('reason')}
      />
      <div>
        <Button type="submit" disabled={isSubmitting}>
          {suspending ? 'Suspend user' : 'Reactivate user'}
        </Button>
      </div>
    </form>
  );
}
