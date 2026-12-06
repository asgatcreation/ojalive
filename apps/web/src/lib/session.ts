import 'server-only';

/**
 * Reading the signed-in bidder on the server.
 *
 * Every page that needs identity goes through here rather than through
 * `auth().api` directly, so there is one place that knows how a session turns
 * into "may this person bid, and how much".
 */

import { cache } from 'react';
import { headers } from 'next/headers';
import { readStanding } from '@ojalive/auth';
import {
  bidLimitKobo,
  TIER_LABEL,
  type BidderStanding,
  type Kobo,
  type VerificationTier,
} from '@ojalive/shared';
import { auth, db } from './auth';

export interface SignedInBidder {
  readonly id: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly phone: string | null;
  readonly phoneVerified: boolean;
  readonly standing: BidderStanding;
  readonly tierLabel: string;
  /** `null` means no limit. */
  readonly limitKobo: Kobo | null;
}

/**
 * `cache` is React's per-request memo, not a cross-request cache: several
 * server components on one page ask who is signed in, and they should cost one
 * session lookup between them, not one each.
 */
export const currentBidder = cache(async (): Promise<SignedInBidder | null> => {
  const session = await auth().api.getSession({ headers: await headers() });
  if (session === null) return null;

  // The session carries the tier, but the database is the authority: a tier
  // raised two minutes ago must not wait for a session refresh before the bid
  // button works.
  const standing = await readStanding(db().db, session.user.id);
  if (standing === null) return null;

  const user = session.user as typeof session.user & {
    phoneNumber?: string | null;
    phoneNumberVerified?: boolean | null;
  };

  return {
    id: session.user.id,
    displayName: session.user.name,
    email: session.user.email,
    phone: user.phoneNumber ?? null,
    phoneVerified: user.phoneNumberVerified === true,
    standing,
    tierLabel: TIER_LABEL[standing.tier],
    limitKobo: bidLimitKobo(standing.tier),
  };
});

/** The tier a page can assume for someone who is not signed in at all. */
export const ANONYMOUS_TIER: VerificationTier = 0;
