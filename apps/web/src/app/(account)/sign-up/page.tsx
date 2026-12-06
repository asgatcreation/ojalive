import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatNaira } from '@ojalive/shared';
import { bidLimitKobo } from '@ojalive/shared';
import { Card } from '../../../components/ui';
import { currentBidder } from '../../../lib/session';
import { SignUpForm } from './sign-up-form';

export const metadata: Metadata = {
  title: 'Create your account',
  description: 'Open an Ojà Live account and start bidding in about a minute.',
};

export default async function SignUpPage() {
  if ((await currentBidder()) !== null) redirect('/account');

  const tierOne = bidLimitKobo(1);

  return (
    <div className="mx-auto grid max-w-4xl gap-8 lg:grid-cols-[1fr_20rem]">
      <div>
        <h1 className="font-display text-3xl font-bold">Create your account</h1>
        <p className="mt-2 max-w-md" style={{ color: 'var(--muted)' }}>
          Two steps. This one, then a code by SMS — which is what lets you bid.
        </p>
        <div className="mt-6 max-w-md">
          <Card>
            <SignUpForm />
          </Card>
          <p className="mt-4 text-sm" style={{ color: 'var(--muted)' }}>
            Already have an account?{' '}
            <Link href="/sign-in" style={{ color: 'var(--accent)' }}>
              Sign in
            </Link>
            .
          </p>
        </div>
      </div>

      <aside className="lg:pt-16">
        <Card>
          <p className="text-xs font-semibold tracking-widest uppercase">What happens next</p>
          <ol className="mt-3 flex flex-col gap-3 text-sm" style={{ color: 'var(--muted)' }}>
            <li>
              <span className="font-semibold" style={{ color: 'var(--foreground)' }}>
                Verify your phone.
              </span>{' '}
              A six-digit code by SMS. That alone lets you bid up to{' '}
              <span className="oja-numeric">
                {tierOne === null ? 'any amount' : formatNaira(tierOne)}
              </span>{' '}
              on a lot.
            </li>
            <li>
              <span className="font-semibold" style={{ color: 'var(--foreground)' }}>
                Verify your ID
              </span>{' '}
              when you want to go higher. A staff member reviews it.
            </li>
            <li>
              <span className="font-semibold" style={{ color: 'var(--foreground)' }}>
                Verify your BVN
              </span>{' '}
              to bid without a limit.
            </li>
          </ol>
          <p className="mt-4 text-xs" style={{ color: 'var(--muted)' }}>
            This build runs on sandbox payment keys with demo lots. No real money moves.
          </p>
        </Card>
      </aside>
    </div>
  );
}
