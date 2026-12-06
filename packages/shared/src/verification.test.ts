import { describe, expect, it } from 'vitest';
import { naira } from './money.js';
import {
  bidLimitKobo,
  explainRefusal,
  lowestTierFor,
  mayBid,
  TIER_GRANTED_BY,
  VERIFICATION_TIERS,
  type BidderStanding,
  type VerificationTier,
} from './verification.js';

function bidder(overrides: Partial<BidderStanding> = {}): BidderStanding {
  return { tier: 1, status: 'active', ageConfirmed: true, ...overrides };
}

describe('bidLimitKobo', () => {
  it('gives tier 0 a limit of nothing, not a small limit', () => {
    expect(bidLimitKobo(0)).toBe(0n);
  });

  it('gives tier 3 no limit at all', () => {
    expect(bidLimitKobo(3)).toBeNull();
  });

  it('never lowers the limit as the tier rises', () => {
    // The interesting property: a bidder who verifies more can never end up
    // able to bid less. A typo in the table would break this before it ever
    // reached a lot page.
    let previous = 0n;
    for (const tier of VERIFICATION_TIERS) {
      const limit = bidLimitKobo(tier);
      if (limit === null) continue;
      expect(limit).toBeGreaterThanOrEqual(previous);
      previous = limit;
    }
  });
});

describe('lowestTierFor', () => {
  it.each([
    [naira(1_000), 1],
    [naira(500_000), 1],
    [naira(500_001), 2],
    [naira(10_000_000), 2],
    [naira(10_000_001), 3],
    [naira(900_000_000), 3],
  ])('puts %s at tier %s', (amount, tier) => {
    expect(lowestTierFor(amount)).toBe(tier);
  });

  it('never suggests tier 0, which can bid nothing', () => {
    for (const amount of [1n, naira(1), naira(50_000_000)]) {
      expect(lowestTierFor(amount)).not.toBe(0);
    }
  });
});

describe('mayBid', () => {
  it('lets a phone-verified bidder bid inside the cap', () => {
    expect(mayBid(bidder(), naira(400_000))).toEqual({ allowed: true });
  });

  it('lets the bid exactly at the cap through', () => {
    // An off-by-one here is the difference between a limit that reads ₦500,000
    // and one that means ₦499,999.
    expect(mayBid(bidder(), naira(500_000))).toEqual({ allowed: true });
  });

  it('refuses one kobo over the cap', () => {
    const decision = mayBid(bidder(), naira(500_000) + 1n);
    expect(decision).toMatchObject({
      allowed: false,
      refusal: 'above_tier_limit',
      tierNeeded: 2,
    });
  });

  it('tells an unverified bidder to verify rather than that the lot is dear', () => {
    const decision = mayBid(bidder({ tier: 0 }), naira(1_000));
    expect(decision).toMatchObject({ allowed: false, refusal: 'verification_required' });
  });

  it('lets tier 3 bid an amount no other tier could', () => {
    expect(mayBid(bidder({ tier: 3 }), naira(4_000_000_000))).toEqual({ allowed: true });
  });

  /**
   * The order of the checks is part of the contract: a suspended account must
   * never be told to go and verify its ID.
   */
  it('reports suspension before anything about tiers', () => {
    const decision = mayBid(bidder({ status: 'suspended', tier: 0 }), naira(50_000_000));
    expect(decision).toEqual({ allowed: false, refusal: 'account_suspended' });
  });

  it('reports a closed account before a suspended one', () => {
    expect(mayBid(bidder({ status: 'closed', tier: 0 }), naira(1))).toEqual({
      allowed: false,
      refusal: 'account_closed',
    });
  });

  it('asks for age confirmation before asking for verification', () => {
    const decision = mayBid(bidder({ ageConfirmed: false, tier: 0 }), naira(1_000));
    expect(decision).toEqual({ allowed: false, refusal: 'age_not_confirmed' });
  });

  it('refuses a zero or negative amount no differently from any other', () => {
    // Amount validation belongs to the engine; this function answers one
    // question and must not grow a second opinion about what a bid is.
    expect(mayBid(bidder(), 0n)).toEqual({ allowed: true });
  });
});

describe('explainRefusal', () => {
  it('says nothing when the bid is allowed', () => {
    expect(explainRefusal({ allowed: true })).toBeNull();
  });

  it('names the limit and the way past it', () => {
    const message = explainRefusal(mayBid(bidder(), naira(600_000)));
    expect(message).toContain('₦500,000');
    expect(message).toContain('Verify your ID');
  });

  it('points a bidder above tier 2 at the BVN check', () => {
    const message = explainRefusal(mayBid(bidder({ tier: 2 }), naira(20_000_000)));
    expect(message).toContain('BVN');
  });

  it('has a sentence for every refusal it can produce', () => {
    const cases: BidderStanding[] = [
      bidder({ status: 'closed' }),
      bidder({ status: 'suspended' }),
      bidder({ ageConfirmed: false }),
      bidder({ tier: 0 }),
      bidder({ tier: 1 }),
    ];
    for (const standing of cases) {
      const decision = mayBid(standing, naira(50_000_000));
      if (decision.allowed) continue;
      expect(explainRefusal(decision)).toMatch(/\S/);
    }
  });
});

describe('TIER_GRANTED_BY', () => {
  it('maps every kind of check to the tier it earns', () => {
    expect(TIER_GRANTED_BY).toEqual({ phone_otp: 1, id_document: 2, bvn: 3 });
  });

  it('grants a tier that exists', () => {
    for (const tier of Object.values(TIER_GRANTED_BY)) {
      expect(VERIFICATION_TIERS).toContain(tier satisfies VerificationTier);
    }
  });
});
