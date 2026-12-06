import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { listVerifications } from '@ojalive/auth';
import {
  formatLagos,
  formatNaira,
  TIER_LABEL,
  VERIFICATION_TIERS,
  bidLimitKobo,
} from '@ojalive/shared';
import { Badge, Button, Card, SectionHeading, Stat } from '../../../components/ui';
import { db } from '../../../lib/auth';
import { currentBidder } from '../../../lib/session';
import { SignOutButton } from './sign-out-button';

export const metadata: Metadata = {
  title: 'Your account',
  robots: { index: false, follow: false },
};

const KIND_LABEL = {
  phone_otp: 'Phone',
  id_document: 'ID document',
  bvn: 'BVN',
} as const;

const STATUS_TONE = {
  approved: 'accent',
  pending: 'neutral',
  rejected: 'urgent',
  expired: 'neutral',
} as const;

export default async function AccountPage() {
  const bidder = await currentBidder();
  if (bidder === null) redirect('/sign-in?next=/account');

  const checks = await listVerifications(db().db, bidder.id);

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">{bidder.displayName}</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
            {bidder.email ?? 'No email on file'}
            {bidder.phone === null ? '' : ` · ${bidder.phone}`}
          </p>
        </div>
        <SignOutButton />
      </header>

      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-5">
          <Card>
            <SectionHeading hint="What you may commit on a single lot">
              Your bidding limit
            </SectionHeading>
            <div className="flex flex-wrap items-end justify-between gap-6">
              <Stat label="Limit">
                <p className="oja-numeric text-4xl font-extrabold tracking-tight">
                  {bidder.limitKobo === null ? 'No limit' : formatNaira(bidder.limitKobo)}
                </p>
              </Stat>
              <Stat label="Verification">
                <Badge tone={bidder.standing.tier === 0 ? 'neutral' : 'accent'}>
                  {bidder.tierLabel}
                </Badge>
              </Stat>
            </div>

            {/*
              The whole ladder, not just the next rung: someone deciding whether
              to hand over a BVN deserves to see what it buys before they start,
              not after.
            */}
            <dl className="mt-6 flex flex-col gap-2 text-sm">
              {VERIFICATION_TIERS.map((tier) => {
                const limit = bidLimitKobo(tier);
                const reached = bidder.standing.tier >= tier;
                return (
                  <div
                    key={tier}
                    className="flex items-baseline justify-between gap-4 border-t pt-2 first:border-t-0 first:pt-0"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <dt style={{ color: reached ? 'var(--foreground)' : 'var(--muted)' }}>
                      {reached ? '✓ ' : ''}
                      {TIER_LABEL[tier]}
                    </dt>
                    <dd
                      className="oja-numeric font-medium"
                      style={{ color: reached ? 'var(--foreground)' : 'var(--muted)' }}
                    >
                      {tier === 0
                        ? 'Browse only'
                        : limit === null
                          ? 'No limit'
                          : formatNaira(limit)}
                    </dd>
                  </div>
                );
              })}
            </dl>

            {bidder.standing.tier === 0 ? (
              <div className="mt-5">
                <Link href="/verify-phone">
                  <Button>Verify my phone</Button>
                </Link>
              </div>
            ) : null}
          </Card>

          <Card>
            <SectionHeading hint="Newest first">Your verification checks</SectionHeading>
            {checks.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--muted)' }}>
                Nothing yet. Verifying your phone is the first one.
              </p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {checks.map((check) => (
                  <li
                    key={check.id}
                    className="flex items-baseline justify-between gap-4 border-t pt-2 first:border-t-0 first:pt-0"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <span className="flex items-baseline gap-2">
                      <span className="font-medium">{KIND_LABEL[check.kind]}</span>
                      <span style={{ color: 'var(--muted)' }}>
                        {formatLagos(check.createdAt.getTime())}
                      </span>
                    </span>
                    <Badge tone={STATUS_TONE[check.status]}>{check.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-4 text-xs" style={{ color: 'var(--muted)' }}>
              An ID document or a BVN is encrypted before it reaches our database and is never shown
              back to anyone, here or in the staff console.
            </p>
          </Card>
        </div>

        <aside className="flex flex-col gap-5">
          <Card>
            <p className="text-xs font-semibold tracking-widest uppercase">Account</p>
            <dl className="mt-3 flex flex-col gap-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt style={{ color: 'var(--muted)' }}>Status</dt>
                <dd className="font-medium">{bidder.standing.status}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: 'var(--muted)' }}>Age confirmed</dt>
                <dd className="font-medium">{bidder.standing.ageConfirmed ? 'Yes' : 'No'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: 'var(--muted)' }}>Phone verified</dt>
                <dd className="font-medium">{bidder.phoneVerified ? 'Yes' : 'No'}</dd>
              </div>
            </dl>
          </Card>

          <Card>
            <p className="text-xs font-semibold tracking-widest uppercase">Coming next</p>
            <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
              ID and BVN verification, your watchlist, your bids and your deposits arrive with the
              later milestones. Until then this page shows what the bid path already enforces.
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}
