import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Card } from '../../../components/ui';
import { currentBidder } from '../../../lib/session';
import { SignInForm } from './sign-in-form';

export const metadata: Metadata = {
  title: 'Sign in',
  robots: { index: false, follow: true },
};

/**
 * `next` is taken from the query string, so it has to be treated as something a
 * stranger wrote: only a path on this site is accepted. A full URL here would
 * be an open redirect, which is how a convincing phishing link gets made out of
 * a real sign-in page.
 */
function safeNext(raw: string | undefined): string {
  if (raw === undefined) return '/account';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/account';
  return raw;
}

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if ((await currentBidder()) !== null) redirect('/account');

  const params = await searchParams;
  const raw = params['next'];
  const next = safeNext(typeof raw === 'string' ? raw : undefined);

  return (
    <div className="mx-auto max-w-md">
      <h1 className="font-display text-3xl font-bold">Sign in</h1>
      <p className="mt-2" style={{ color: 'var(--muted)' }}>
        Welcome back.
      </p>
      <div className="mt-6">
        <Card>
          <SignInForm next={next} />
        </Card>
      </div>
      <p className="mt-4 text-sm" style={{ color: 'var(--muted)' }}>
        No account yet?{' '}
        <Link href="/sign-up" style={{ color: 'var(--accent)' }}>
          Create one
        </Link>
        . It takes about a minute.
      </p>
    </div>
  );
}
