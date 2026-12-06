import type { ReactNode } from 'react';
import { SiteHeader } from '../../components/site/header';
import { SiteFooter } from '../../components/site/footer';
import { currentBidder } from '../../lib/session';

/**
 * Nothing under here may be prerendered or cached. Every page in this group is
 * about one signed-in person, and a cached account page is somebody else's
 * bidding limit on your screen.
 */
export const dynamic = 'force-dynamic';

/**
 * The frame the account pages share.
 *
 * It reads the session once, here, and the pages under it read it again
 * through `currentBidder` — which costs nothing, because that function is
 * memoised for the request.
 */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const bidder = await currentBidder();

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader signedInAs={bidder?.displayName} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10">{children}</main>
      <SiteFooter />
    </div>
  );
}
