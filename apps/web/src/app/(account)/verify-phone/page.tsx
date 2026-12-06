import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { bidLimitKobo, formatNaira } from '@ojalive/shared';
import { Badge, Card } from '../../../components/ui';
import { currentBidder } from '../../../lib/session';
import { VerifyPhoneForm } from './verify-phone-form';

export const metadata: Metadata = {
  title: 'Verify your phone',
  robots: { index: false, follow: false },
};

export default async function VerifyPhonePage() {
  const bidder = await currentBidder();
  if (bidder === null) redirect('/sign-in?next=/verify-phone');

  const tierOne = bidLimitKobo(1);

  return (
    <div className="mx-auto max-w-md">
      <h1 className="font-display text-3xl font-bold">Verify your phone</h1>
      <p className="mt-2" style={{ color: 'var(--muted)' }}>
        This is the step that lets you bid. It takes about a minute.
      </p>

      {bidder.phoneVerified ? (
        <div className="mt-6">
          <Card>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-semibold">Your number is already verified.</p>
                <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
                  You can verify a different one below if you have changed it.
                </p>
              </div>
              <Badge tone="accent">{bidder.tierLabel}</Badge>
            </div>
          </Card>
        </div>
      ) : null}

      <div className="mt-6">
        <Card>
          <VerifyPhoneForm initialPhone={bidder.phone} />
        </Card>
      </div>

      <p className="mt-4 text-sm" style={{ color: 'var(--muted)' }}>
        A verified phone lets you bid up to{' '}
        <span className="oja-numeric">
          {tierOne === null ? 'any amount' : formatNaira(tierOne)}
        </span>{' '}
        on a single lot. Your number is never shown to other bidders.
      </p>
    </div>
  );
}
