'use client';

/**
 * The form pieces, kept apart from `ui.tsx` because every one of them is a
 * client component and `ui.tsx` is not.
 *
 * Nothing clever: a label that is always present, a hint that is always in the
 * same place, and an error that is announced rather than only coloured. A
 * sign-up form is the first thing a bidder meets, and it is the place where
 * being plain is worth more than being interesting.
 */

import type { ReactNode } from 'react';

export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-semibold" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {hint === undefined ? null : (
        <p className="text-xs" style={{ color: 'var(--muted)' }}>
          {hint}
        </p>
      )}
      {error === undefined ? null : (
        <p className="text-xs font-medium" style={{ color: 'var(--urgent)' }}>
          {error}
        </p>
      )}
    </div>
  );
}

export function TextInput({
  id,
  name,
  type = 'text',
  value,
  onChange,
  placeholder,
  autoComplete,
  inputMode,
  required = false,
  disabled = false,
  invalid = false,
  maxLength,
}: {
  id: string;
  name: string;
  type?: 'text' | 'email' | 'password' | 'tel';
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  inputMode?: 'text' | 'numeric' | 'tel' | 'email';
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  maxLength?: number;
}) {
  return (
    <input
      id={id}
      name={name}
      type={type}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      placeholder={placeholder}
      autoComplete={autoComplete}
      inputMode={inputMode}
      required={required}
      disabled={disabled}
      maxLength={maxLength}
      aria-invalid={invalid}
      className="w-full rounded-xl border px-3 py-2.5 text-base outline-none disabled:opacity-60"
      style={{
        borderColor: invalid ? 'var(--urgent)' : 'var(--border)',
        background: 'var(--surface-sunken)',
        color: 'var(--foreground)',
      }}
    />
  );
}

export function Checkbox({
  id,
  checked,
  onChange,
  children,
  disabled = false,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm" htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
        className="mt-0.5 size-4 shrink-0"
        style={{ accentColor: 'var(--accent)' }}
      />
      <span>{children}</span>
    </label>
  );
}

/**
 * The one place a form failure is shown.
 *
 * `role="alert"` so a screen reader hears it without the user hunting for the
 * red text, and the message is whatever the server said rather than a generic
 * "something went wrong" — an auth error a bidder cannot act on is an auth
 * error that becomes a support e-mail.
 */
export function FormError({ children }: { children: ReactNode }) {
  if (children === null || children === undefined || children === '') return null;
  return (
    <p
      role="alert"
      className="rounded-xl px-3 py-2 text-sm"
      style={{ background: 'var(--urgent-wash)', color: 'var(--urgent)' }}
    >
      {children}
    </p>
  );
}

export function FormNote({ children }: { children: ReactNode }) {
  return (
    <p
      className="rounded-xl px-3 py-2 text-sm"
      style={{ background: 'var(--accent-wash)', color: 'var(--accent-strong)' }}
    >
      {children}
    </p>
  );
}

/**
 * A submit button.
 *
 * Separate from `ui.tsx`'s `Button` because this one is `type="submit"`, knows
 * it can be busy, and must keep its width while the label changes — a button
 * that shrinks from "Create account" to "Working…" moves the thing underneath
 * it just as somebody is reaching for it.
 */
export function SubmitButton({
  children,
  busy = false,
  busyLabel = 'Working…',
  disabled = false,
}: {
  children: ReactNode;
  busy?: boolean;
  busyLabel?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={busy || disabled}
      aria-busy={busy}
      className="inline-flex w-full items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-60"
      style={{ background: 'var(--accent)', color: 'var(--accent-on)' }}
    >
      {busy ? busyLabel : children}
    </button>
  );
}
