'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Field, FormError, FormNote, SubmitButton, TextInput } from '../../../components/forms';
import { Button } from '../../../components/ui';
import { authClient } from '../../../lib/auth-client';

/**
 * Two steps on one page: the number, then the code.
 *
 * On one page rather than two because the SMS arrives in seconds and sending a
 * bidder to a second URL in between loses the ones whose network drops. The
 * number stays on screen while the code is typed, so a typo in it is visible
 * at the moment it matters.
 */
type Step = 'number' | 'code';

/**
 * Mirrors `normaliseNigerianNumber` in `@ojalive/auth`, which is the authority:
 * this copy only exists so the field can be corrected as it is typed, without
 * pulling a server-only package into the browser bundle. The server normalises
 * again and its answer is the one that counts.
 */
function tidyNumber(input: string): string {
  const trimmed = input.replace(/[\s()-]/g, '');
  if (/^\+234[789]\d{9}$/.test(trimmed)) return trimmed;
  const withoutPrefix = trimmed.startsWith('+234')
    ? trimmed.slice(4)
    : trimmed.startsWith('234')
      ? trimmed.slice(3)
      : trimmed;
  const local = /^0?([789]\d{9})$/.exec(withoutPrefix);
  return local === null ? input.trim() : `+234${local[1]!}`;
}

function looksLikeNigerianMobile(input: string): boolean {
  return /^\+234[789]\d{9}$/.test(tidyNumber(input));
}

export function VerifyPhoneForm({ initialPhone }: { initialPhone: string | null }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>('number');
  const [phone, setPhone] = useState(initialPhone ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  async function sendCode(): Promise<void> {
    setError('');
    setNote('');
    const tidied = tidyNumber(phone);
    if (!looksLikeNigerianMobile(tidied)) {
      setError('That does not look like a Nigerian mobile number. For example: 0803 123 4567.');
      return;
    }

    setBusy(true);
    const result = await authClient.phoneNumber.sendOtp({ phoneNumber: tidied });
    setBusy(false);
    if (result.error !== undefined && result.error !== null) {
      setError(result.error.message ?? 'We could not send the code. Try again in a moment.');
      return;
    }
    setPhone(tidied);
    setStep('code');
    setNote(`We sent a six-digit code to ${tidied}. It expires in five minutes.`);
  }

  async function verify(): Promise<void> {
    setError('');
    if (!/^\d{6}$/.test(code)) {
      setError('The code is six digits.');
      return;
    }

    setBusy(true);
    const result = await authClient.phoneNumber.verify({
      phoneNumber: tidyNumber(phone),
      code,
      // This is also the moment the number is saved against the account; until
      // it is verified it is just something somebody typed.
      updatePhoneNumber: true,
    });
    setBusy(false);
    if (result.error !== undefined && result.error !== null) {
      setError('That code is wrong or has expired. Ask for a new one.');
      return;
    }

    router.push('/account');
    router.refresh();
  }

  if (step === 'number') {
    return (
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void sendCode();
        }}
        noValidate
      >
        <Field
          label="Your mobile number"
          htmlFor="phone"
          hint="Nigerian mobile. 0803 123 4567 and +234 803 123 4567 both work."
        >
          <TextInput
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={setPhone}
            autoComplete="tel"
            placeholder="0803 123 4567"
            required
            invalid={error !== '' && !looksLikeNigerianMobile(phone)}
          />
        </Field>
        <FormError>{error}</FormError>
        <SubmitButton busy={busy} busyLabel="Sending the code…">
          Send me a code
        </SubmitButton>
      </form>
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void verify();
      }}
      noValidate
    >
      {note === '' ? null : <FormNote>{note}</FormNote>}

      <Field label="The six-digit code" htmlFor="code">
        <TextInput
          id="code"
          name="code"
          inputMode="numeric"
          value={code}
          onChange={(value) => {
            setCode(value.replace(/\D/g, '').slice(0, 6));
          }}
          autoComplete="one-time-code"
          placeholder="123456"
          maxLength={6}
          required
          invalid={error !== ''}
        />
      </Field>

      <FormError>{error}</FormError>
      <SubmitButton busy={busy} busyLabel="Checking…">
        Verify my number
      </SubmitButton>

      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="text-sm underline"
          style={{ color: 'var(--muted)' }}
          onClick={() => {
            setStep('number');
            setCode('');
            setError('');
            setNote('');
          }}
        >
          Change the number
        </button>
        <Button
          variant="quiet"
          disabled={busy}
          onClick={() => {
            void sendCode();
          }}
        >
          Send it again
        </Button>
      </div>
    </form>
  );
}
