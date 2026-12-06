'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Field, FormError, SubmitButton, TextInput } from '../../../components/forms';
import { signIn } from '../../../lib/auth-client';

export function SignInForm({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError('');
    setBusy(true);

    const result = await signIn.email({ email, password });
    if (result.error !== undefined && result.error !== null) {
      setBusy(false);
      // One message for a wrong e-mail and a wrong password, deliberately:
      // distinguishing them tells anyone who asks which addresses have
      // accounts here.
      setError('That email and password do not match an account.');
      return;
    }

    router.push(next);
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

      <Field label="Password" htmlFor="password">
        <TextInput
          id="password"
          name="password"
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          required
        />
      </Field>

      <FormError>{error}</FormError>
      <SubmitButton busy={busy} busyLabel="Signing you in…">
        Sign in
      </SubmitButton>
    </form>
  );
}
