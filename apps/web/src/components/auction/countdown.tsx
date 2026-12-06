'use client';

import { useEffect, useState } from 'react';
import { formatCountdown } from '@ojalive/shared';

/**
 * The countdown on a lot.
 *
 * Three things this component is careful about, all of them learned from the
 * rest of the project rather than invented here:
 *
 * 1. **The server's clock decides when a lot closes**, not the phone's. The
 *    page passes `serverSkewMillis` — the difference measured by the clock
 *    exchange in `packages/live` — and every tick applies it. A phone twenty
 *    minutes fast must not show a lot as closed while it is still taking bids.
 * 2. **No hydration mismatch.** The first render uses the remaining time the
 *    server computed and passed in, so the server HTML and the first client
 *    render agree exactly. Ticking only starts after mount.
 * 3. **Inside the soft-close window it changes colour and says so**, because
 *    "this lot will extend if you bid" is the single most useful thing a bidder
 *    can know in the last two minutes. The sentence is only spelled out at the
 *    large size: on a card in a grid the colour alone carries it, and the extra
 *    line would push every other card's price out of line.
 */
export function Countdown({
  endsAtMillis,
  initialRemainingMillis,
  softCloseWindowMillis,
  serverSkewMillis = 0,
  size = 'normal',
}: {
  endsAtMillis: number;
  /** Computed on the server, so the first paint is identical on both sides. */
  initialRemainingMillis: number;
  softCloseWindowMillis: number;
  /** server time minus client time, from the clock exchange. */
  serverSkewMillis?: number;
  size?: 'normal' | 'large';
}) {
  const [remaining, setRemaining] = useState(initialRemainingMillis);

  useEffect(() => {
    const tick = (): void => {
      setRemaining(endsAtMillis - (Date.now() + serverSkewMillis));
    };
    tick();
    const timer = setInterval(tick, 1_000);
    return () => {
      clearInterval(timer);
    };
  }, [endsAtMillis, serverSkewMillis]);

  const closed = remaining <= 0;
  const closing = !closed && remaining <= softCloseWindowMillis;
  const colour = closed ? 'var(--muted)' : closing ? 'var(--urgent)' : 'var(--foreground)';

  return (
    <div className="flex flex-col gap-1">
      <span
        className={`oja-numeric font-bold tabular-nums ${
          size === 'large' ? 'text-4xl tracking-tight sm:text-5xl' : 'text-lg'
        }`}
        style={{ color: colour }}
      >
        {formatCountdown(remaining)}
      </span>
      {closing && size === 'large' ? (
        <span className="text-xs font-semibold" style={{ color: 'var(--urgent)' }}>
          A bid now extends the lot
        </span>
      ) : null}
    </div>
  );
}
