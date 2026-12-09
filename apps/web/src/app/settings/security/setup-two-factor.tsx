'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { totpCodeSchema, type TwoFactorSetup } from '@app/shared';
import { Alert, Button, TextField } from '@app/ui';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { api, session } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { groupSecret } from '@/lib/auth/two-factor';

/** Start setup → scan the QR code (or type the secret) → confirm with a code. */
export function SetupTwoFactor() {
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      setSetup(await api.auth.setupTwoFactor());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setStarting(false);
    }
  };

  if (setup === null) {
    return (
      <div className="flex flex-col gap-3">
        {error !== null && <Alert tone="error">{error}</Alert>}
        <div>
          <Button loading={starting} onClick={() => void start()}>
            Set up two-factor
          </Button>
        </div>
      </div>
    );
  }
  return <ConfirmSetup setup={setup} />;
}

function ConfirmSetup({ setup }: { setup: TwoFactorSetup }) {
  const qr = useQrCode(setup.otpauthUrl);
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(totpCodeSchema), defaultValues: { code: '' } });

  const onSubmit = handleSubmit(async ({ code }) => {
    setError(null);
    try {
      session.updateUser(await api.auth.enableTwoFactor(code));
    } catch (e) {
      setError(errorMessage(e));
    }
  });

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-4" noValidate>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
        <li>Scan this code with your authenticator app.</li>
        <li>Enter the 6-digit code the app shows to finish.</li>
      </ol>
      <div className="flex flex-wrap items-center gap-6">
        {qr === null ? (
          <div className="size-44 rounded-lg bg-surface-raised" aria-hidden />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- a local data URL, nothing to optimise
          <img
            src={qr}
            alt="QR code for your authenticator app"
            className="size-44 rounded-lg bg-white p-2"
          />
        )}
        <div className="text-sm">
          <p className="text-text-muted">Can&apos;t scan? Enter this key:</p>
          <code className="mt-1 block font-mono text-base tracking-wider" aria-label="Setup key">
            {groupSecret(setup.secret)}
          </code>
        </div>
      </div>
      <TextField
        label="Code from the app"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        className="max-w-48"
        error={errors.code?.message}
        {...register('code')}
      />
      {error !== null && <Alert tone="error">{error}</Alert>}
      <div>
        <Button type="submit" loading={isSubmitting}>
          Turn on two-factor
        </Button>
      </div>
    </form>
  );
}

/** QR code as a data URL, drawn in the browser (the secret never leaves this page). */
function useQrCode(text: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(text, { margin: 1, width: 176 })
      .then((data) => {
        if (live) setUrl(data);
      })
      .catch(() => {
        if (live) setUrl(null);
      });
    return () => {
      live = false;
    };
  }, [text]);
  return url;
}
