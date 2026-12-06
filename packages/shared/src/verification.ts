/**
 * Verification tiers and what each one is allowed to bid (design doc §6.1).
 *
 * A tier is earned, not chosen: tier 1 by verifying a phone, tier 2 by an ID
 * document a human has reviewed, tier 3 by a BVN check. The tier then decides
 * the most a bidder may commit on one lot.
 *
 * This file is pure and has no idea how a tier was earned, where the user row
 * lives or how an SMS is sent. That matters because the same answer has to be
 * given in three places — the web page that greys out the bid button, the REST
 * endpoint and the socket handler — and three implementations of a money limit
 * is three chances to disagree about who may spend what.
 *
 * The limit is **per lot**, not per bid: it is the most this bidder may end up
 * owing if their maximum is taken all the way. A bidder with a ₦500,000 limit
 * cannot place a ₦400,000 bid on a lot and then raise it to ₦900,000, because
 * each attempt is checked against the same limit.
 */

import { formatNaira, naira, type Kobo } from './money.js';

/** 0 browse, 1 phone, 2 ID document, 3 BVN. Stored as a `smallint`. */
export type VerificationTier = 0 | 1 | 2 | 3;

export const VERIFICATION_TIERS = [0, 1, 2, 3] as const;

/** How a tier is earned. One row per attempt in `user_verifications`. */
export type VerificationKind = 'phone_otp' | 'id_document' | 'bvn';

export type VerificationStatus = 'pending' | 'approved' | 'rejected' | 'expired';

/** The tier each kind of check grants once it is approved. */
export const TIER_GRANTED_BY: Readonly<Record<VerificationKind, VerificationTier>> = {
  phone_otp: 1,
  id_document: 2,
  bvn: 3,
};

/**
 * The most one lot may cost a bidder at each tier. `null` is no limit.
 *
 * The numbers are deliberately cautious at the bottom. Tier 1 costs a bidder
 * one SMS, so it is the tier a stranger reaches in a minute, and the cap is set
 * where losing the whole amount to a dispute would not sink us. Tier 3 has a
 * BVN behind it, which is a real, traceable identity.
 */
const LIMIT_KOBO: Readonly<Record<VerificationTier, Kobo | null>> = {
  0: 0n,
  1: naira(500_000),
  2: naira(10_000_000),
  3: null,
};

/** The most this tier may commit on one lot, or `null` for no limit. */
export function bidLimitKobo(tier: VerificationTier): Kobo | null {
  return LIMIT_KOBO[tier];
}

/**
 * The lowest tier that could bid this amount, or `null` if no tier can — which
 * cannot happen today, because tier 3 has no limit, but the caller should not
 * have to know that.
 */
export function lowestTierFor(amountKobo: Kobo): VerificationTier | null {
  for (const tier of VERIFICATION_TIERS) {
    const limit = LIMIT_KOBO[tier];
    if (limit === null) return tier;
    if (limit > 0n && amountKobo <= limit) return tier;
  }
  return null;
}

/** Everything about a bidder that bears on whether they may bid. */
export interface BidderStanding {
  readonly tier: VerificationTier;
  readonly status: 'active' | 'suspended' | 'closed';
  /** Nigerian auction law and our own terms: bidders are 18 or over. */
  readonly ageConfirmed: boolean;
}

/**
 * Why a bidder may not bid. Enumerated rather than free text, for the same
 * reason the engine's rejection reasons are: the bidder reads it, and we count
 * them.
 */
export type BiddingRefusal =
  | 'account_suspended'
  | 'account_closed'
  | 'age_not_confirmed'
  | 'verification_required'
  | 'above_tier_limit';

export type BiddingDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly refusal: BiddingRefusal;
      /** The tier that would allow it, where moving up is the way through. */
      readonly tierNeeded?: VerificationTier;
      /** This bidder's current limit, so the page can say what it is. */
      readonly limitKobo?: Kobo;
    };

/**
 * May this bidder commit this much on one lot?
 *
 * The order of the checks is the order a person would ask them in, and it is
 * deliberate: a suspended account is told it is suspended, not that it needs a
 * higher tier. Telling someone to verify their ID when the real problem is that
 * we have suspended them wastes their afternoon.
 */
export function mayBid(bidder: BidderStanding, amountKobo: Kobo): BiddingDecision {
  if (bidder.status === 'closed') return { allowed: false, refusal: 'account_closed' };
  if (bidder.status === 'suspended') return { allowed: false, refusal: 'account_suspended' };
  if (!bidder.ageConfirmed) return { allowed: false, refusal: 'age_not_confirmed' };

  const limit = bidLimitKobo(bidder.tier);
  if (limit === null) return { allowed: true };

  // Tier 0 has a limit of zero, which is a different sentence from "that lot is
  // too expensive for you": it has verified nothing at all.
  if (limit === 0n) {
    return {
      allowed: false,
      refusal: 'verification_required',
      tierNeeded: lowestTierFor(amountKobo) ?? 3,
      limitKobo: 0n,
    };
  }

  if (amountKobo > limit) {
    return {
      allowed: false,
      refusal: 'above_tier_limit',
      tierNeeded: lowestTierFor(amountKobo) ?? 3,
      limitKobo: limit,
    };
  }

  return { allowed: true };
}

/**
 * One sentence a bidder can act on.
 *
 * Kept here beside the rule rather than in the web app, so the page, the API
 * error and the e-mail cannot drift into saying three different things about
 * the same refusal.
 */
export function explainRefusal(decision: BiddingDecision): string | null {
  if (decision.allowed) return null;
  switch (decision.refusal) {
    case 'account_closed':
      return 'This account is closed and cannot bid.';
    case 'account_suspended':
      return 'This account is suspended. Contact support to sort it out.';
    case 'age_not_confirmed':
      return 'Confirm that you are 18 or over before bidding.';
    case 'verification_required':
      return 'Verify your phone number to start bidding. It takes about a minute.';
    case 'above_tier_limit': {
      const limit =
        decision.limitKobo === undefined ? '' : ` of ${formatNaira(decision.limitKobo)}`;
      const next =
        decision.tierNeeded === 3
          ? 'Verify your BVN to bid without a limit.'
          : 'Verify your ID to raise it.';
      return `This is above your current bidding limit${limit}. ${next}`;
    }
  }
}

/** What a tier is called where a person reads it. */
export const TIER_LABEL: Readonly<Record<VerificationTier, string>> = {
  0: 'Not verified',
  1: 'Phone verified',
  2: 'ID verified',
  3: 'BVN verified',
};
