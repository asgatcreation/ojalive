/**
 * The small, boring pieces every page is built from.
 *
 * Deliberately few and deliberately plain. The interesting parts of this site
 * are the countdown and the bid panel; everything around them should be quiet
 * enough that the price is the loudest thing on the page.
 *
 * Every colour here comes from the semantic token layer in `globals.css`, never
 * from the palette directly, which is why none of these components knows that
 * the accent turns gold in the dark.
 */

import type { ReactNode } from 'react';

export type Tone = 'neutral' | 'accent' | 'live' | 'urgent';

const toneStyles: Record<Tone, { background: string; color: string }> = {
  neutral: { background: 'var(--surface-sunken)', color: 'var(--muted)' },
  accent: { background: 'var(--accent-wash)', color: 'var(--accent-strong)' },
  live: { background: 'var(--live-wash)', color: 'var(--live)' },
  urgent: { background: 'var(--urgent-wash)', color: 'var(--urgent)' },
};

export function Badge({
  children,
  tone = 'neutral',
  dot = false,
}: {
  children: ReactNode;
  tone?: Tone;
  /** A pulsing dot, for a state that is true right now rather than a label. */
  dot?: boolean;
}) {
  const style = toneStyles[tone];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide"
      style={{ background: style.background, color: style.color }}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="oja-pulse inline-block size-1.5 rounded-full"
          style={{ background: 'currentColor' }}
        />
      ) : null}
      {children}
    </span>
  );
}

export function Card({
  children,
  className = '',
  padded = true,
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  return (
    <div
      className={`overflow-hidden border ${padded ? 'p-5' : ''} ${className}`}
      style={{
        background: 'var(--surface)',
        borderColor: 'var(--border)',
        borderRadius: 'var(--radius-lg)',
      }}
    >
      {children}
    </div>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'quiet';

/**
 * A button. `primary` is reserved for the one action a screen is for — placing
 * a bid — so a lot page never shows two of them.
 */
export function Button({
  children,
  variant = 'primary',
  type = 'button',
  full = false,
  disabled = false,
  onClick,
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  type?: 'button' | 'submit';
  full?: boolean;
  disabled?: boolean;
  /** Only a client component may pass this; a server page leaves it out. */
  onClick?: () => void;
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';
  const style =
    variant === 'primary'
      ? { background: 'var(--accent)', color: 'var(--accent-on)', border: '1px solid transparent' }
      : variant === 'secondary'
        ? {
            background: 'var(--surface)',
            color: 'var(--foreground)',
            border: '1px solid var(--border)',
          }
        : { background: 'transparent', color: 'var(--muted)', border: '1px solid transparent' };

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${full ? 'w-full' : ''}`}
      style={style}
    >
      {children}
    </button>
  );
}

/**
 * A heading with an optional note beside it. The note sits beside the heading
 * on a wide screen and under it on a phone: side by side at 375px, a
 * three-word heading wraps to three lines.
 */
export function SectionHeading({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
      <h2 className="font-display text-xl font-bold tracking-tight">{children}</h2>
      {hint === undefined ? null : (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {hint}
        </p>
      )}
    </div>
  );
}

/** A label above a value, used wherever a figure needs naming. */
export function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p
        className="text-xs font-semibold tracking-widest uppercase"
        style={{ color: 'var(--muted)' }}
      >
        {label}
      </p>
      <div className="mt-1">{children}</div>
    </div>
  );
}
