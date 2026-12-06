'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Checkbox, Field, FormError, SubmitButton, TextInput } from '../../../components/forms';
import { signUp } from '../../../lib/auth-client';
import { confirmAgeAction } from '../actions';

/**
 * Creating an account.
 *
 * Four fields and a tick box, and no phone number: the phone is collected on
 * the next page, where verifying it is the whole point and the SMS arrives
 * while the bidder is looking at the input. Asking for it here would mean
 * asking twice.
 *
 * The age box is not decoration. Our terms and Nigerian auction practice both
 * put the floor at 18, and `users.age_confirmed_at` records when they said so,
 * because that is the question a disputed sale asks.
 */
export function SignUpForm() {
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError('');

    if (!ageConfirmed) {
      setError('You must confirm that you are 18 or over.');
      return;
    }
    if (password.length < 10) {
      setError('Your password needs at least 10 characters.');
      return;
    }

    setBusy(true);
    const result = await signUp.email({ email, password, name: displayName.trim() });
    if (result.error !== undefined && result.error !== null) {
      setBusy(false);
      setError(result.error.message ?? 'That did not work. Check the details and try again.');
      return;
    }

    // Recorded server-side, against the session we have just been given, so a
    // client cannot claim to be 18 without having ticked anything.
    await confirmAgeAction();
    router.push('/verify-phone');
    router.refresh();
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        void onSubmit(event);
      }}
      noValidate
    >
      <Field label="Your name" htmlFor="display-name" hint="Shown on a lot as “Bidder 4412”.">
        <TextInput
          id="display-name"
          name="name"
          value={displayName}
          onChange={setDisplayName}
          autoComplete="name"
          required
          maxLength={80}
        />
      </Field>

      <Field label="Email" htmlFor="email">
        <TextInput
          id="email"
          name="email"
          type="email"
          inputMode="email"
          value={email}
          onChange={setEmail}
          autoComplete="email"
          required
        />
      </Field>

      <Field label="Password" htmlFor="password" hint="At least 10 characters.">
        <TextInput
          id="password"
          name="password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          required
        />
      </Field>

      <Checkbox id="age" checked={ageConfirmed} onChange={setAgeConfirmed}>
        I am 18 or over.
      </Checkbox>

      <FormError>{error}</FormError>
      <SubmitButton busy={busy} busyLabel="Creating your account…">
        Create account
      </SubmitButton>
    </form>
  );
}
