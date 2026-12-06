'use client';

import { useState } from 'react';
import { formatNaira } from '@ojalive/shared';
import { Badge, Button } from '../ui';

/**
 * The bid panel — the one part of the site that has to be right on a 4G phone
 * with one thumb.
 *
 * It is presentational for now: milestone 7's later slices wire it to the
 * socket layer and the authenticated bid endpoint. The shapes it takes are the
 * shapes the engine already produces, so wiring it is a matter of passing real
 * values rather than reworking the component.
 *
 * The thing worth arguing about is the wording. "Maximum" is explained in one
 * plain sentence every time, because proxy bidding is the single most
 * misunderstood idea in online auctions: people believe they will be charged
 * their maximum. They will not, and the panel says so where they are looking.
 */
export function BidPanel({
  priceKobo,
  minimumKobo,
  quickBidsKobo,
  bidCount,
  reserve,
  youLead = false,
  signedIn = true,
  tierAllows = true,
  showCurrentBid = true,
}: {
  priceKobo: bigint;
  minimumKobo: bigint;
  quickBidsKobo: readonly bigint[];
  bidCount: number;
  /** A reserve is reported as existing and met or not — never as an amount. */
  reserve: 'none' | 'met' | 'not_met';
  youLead?: boolean;
  signedIn?: boolean;
  /** Verification tier covers this lot's value. Tier 0 can browse, not bid. */
  tierAllows?: boolean;
  /**
   * False where the page already shows the price in its own band, as the lot
   * page does. One price per screen: two of the same figure at two sizes makes
   * a reader check whether they are the same number.
   */
  showCurrentBid?: boolean;
}) {
  const [maximum, setMaximum] = useState('');

  return (
    <section
      className="flex flex-col gap-4 border p-5"
      style={{
        background: 'var(--surface)',
        borderColor: 'var(--border)',
        borderRadius: 'var(--radius-lg)',
      }}
      aria-label="Place a bid"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p
            className="text-xs font-semibold tracking-widest uppercase"
            style={{ color: 'var(--muted)' }}
          >
            {showCurrentBid ? 'Current bid' : 'Minimum next bid'}
          </p>
          <p
            className={`oja-numeric mt-1 font-extrabold tracking-tight ${
              showCurrentBid ? 'text-4xl' : 'text-2xl'
            }`}
          >
            {formatNaira(showCurrentBid ? priceKobo : minimumKobo)}
          </p>
          <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
            {bidCount === 0
              ? 'No bids yet — open at the starting price'
              : `${String(bidCount)} bids`}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          {youLead ? <Badge tone="accent">You lead</Badge> : null}
          {reserve === 'none' ? (
            <Badge tone="neutral">No reserve</Badge>
          ) : reserve === 'met' ? (
            <Badge tone="accent">Reserve met</Badge>
          ) : (
            <Badge tone="neutral">Reserve not met</Badge>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {quickBidsKobo.map((amount) => (
          <span key={amount.toString()} className="oja-numeric">
            <Button variant="secondary" disabled={!signedIn || !tierAllows}>
              {formatNaira(amount)}
            </Button>
          </span>
        ))}
      </div>

      <div className="flex flex-col gap-2">
        <label className="text-sm font-semibold" htmlFor="maximum-bid">
          Or set your maximum
        </label>
        <div className="flex gap-2">
          <div
            className="flex flex-1 items-center gap-1 rounded-xl border px-3"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-sunken)' }}
          >
            <span aria-hidden="true" style={{ color: 'var(--muted)' }}>
              ₦
            </span>
            <input
              id="maximum-bid"
              inputMode="numeric"
              autoComplete="off"
              className="oja-numeric w-full bg-transparent py-2.5 text-base outline-none"
              placeholder={formatNaira(minimumKobo).replace('₦', '')}
              value={maximum}
              onChange={(event) => {
                setMaximum(event.target.value);
              }}
              disabled={!signedIn || !tierAllows}
            />
          </div>
          <Button disabled={!signedIn || !tierAllows}>Place bid</Button>
        </div>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          We bid for you, one step at a time, up to your maximum. Nobody sees it, and you only pay
          what it takes to stay in front — never your full maximum.
        </p>
      </div>

      {!signedIn ? (
        <p
          className="rounded-xl px-3 py-2 text-sm"
          style={{ background: 'var(--surface-sunken)', color: 'var(--muted)' }}
        >
          Sign in to bid. It takes a phone number and about a minute.
        </p>
      ) : !tierAllows ? (
        <p
          className="rounded-xl px-3 py-2 text-sm"
          style={{ background: 'var(--urgent-wash)', color: 'var(--urgent)' }}
        >
          This lot is above your current bidding limit. Verify your ID to raise it.
        </p>
      ) : null}
    </section>
  );
}
