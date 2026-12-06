/**
 * Moving a bidder between verification tiers, and reading where they stand.
 *
 * Two rules hold here, and both are about not being able to lie later:
 *
 * 1. **A tier and its evidence are written together.** `users.verification_tier`
 *    is the fast answer the bid path reads; `user_verifications` is why it says
 *    what it says. They go in one transaction, so there can never be a bidder
 *    whose tier nothing accounts for.
 * 2. **A tier never silently goes down.** Granting tier 1 to someone already at
 *    2 records the phone check and leaves the tier alone. Taking a tier away is
 *    a separate, deliberate act with its own function and its own audit row.
 */

import { and, desc, eq, isNull } from 'drizzle-orm';
import { users, userVerifications, type Database, type UserVerificationRow } from '@ojalive/db';
import {
  TIER_GRANTED_BY,
  type BidderStanding,
  type VerificationKind,
  type VerificationTier,
} from '@ojalive/shared';
import { encrypt, type EncryptionKey } from './encryption.js';

export class VerificationError extends Error {}

/**
 * `users.verification_tier` is a `smallint`, so the database can hold a 4 even
 * though the type cannot. Anything outside 0–3 is a bug upstream, and the bid
 * path must not be the place that discovers it.
 */
function asTier(value: number): VerificationTier {
  if (value === 0 || value === 1 || value === 2 || value === 3) return value;
  throw new VerificationError(`${String(value)} is not a verification tier`);
}

export interface GrantTierInput {
  readonly userId: string;
  readonly kind: VerificationKind;
  /** The provider's reference for a check we did not perform ourselves. */
  readonly providerRef?: string;
  /** A BVN or an ID document reference. Encrypted before it reaches Postgres. */
  readonly payload?: string;
  /** The staff member who approved it, for a check a human reviewed. */
  readonly reviewedBy?: string;
}

export interface GrantTierResult {
  readonly tier: VerificationTier;
  readonly raised: boolean;
  readonly verificationId: string;
}

/**
 * Record an approved check and raise the bidder's tier to match it.
 *
 * `raised` is false when the bidder was already at or above the tier this check
 * earns — the evidence is still recorded, because "they verified their phone in
 * March" is a fact worth keeping whatever their tier was at the time.
 */
export async function grantTier(
  db: Database,
  key: EncryptionKey,
  input: GrantTierInput,
): Promise<GrantTierResult> {
  const earned = TIER_GRANTED_BY[input.kind];

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ tier: users.verificationTier })
      .from(users)
      .where(eq(users.id, input.userId))
      .for('update');

    if (existing === undefined) {
      throw new VerificationError(`No such user: ${input.userId}`);
    }

    const current = asTier(existing.tier);
    const next = earned > current ? earned : current;

    const [recorded] = await tx
      .insert(userVerifications)
      .values({
        userId: input.userId,
        kind: input.kind,
        status: 'approved',
        providerRef: input.providerRef ?? null,
        payloadEncrypted: input.payload === undefined ? null : encrypt(key, input.payload),
        reviewedBy: input.reviewedBy ?? null,
        reviewedAt: new Date(),
      })
      .returning({ id: userVerifications.id });

    if (next !== current) {
      await tx
        .update(users)
        .set({ verificationTier: next, updatedAt: new Date() })
        .where(eq(users.id, input.userId));
    }

    return { tier: next, raised: next !== current, verificationId: recorded!.id };
  });
}

/**
 * Record a check that failed. No tier moves; the row exists so that a second
 * attempt, or a complaint, has a history behind it.
 */
export async function recordRejectedVerification(
  db: Database,
  input: { userId: string; kind: VerificationKind; providerRef?: string; reviewedBy?: string },
): Promise<string> {
  const [row] = await db
    .insert(userVerifications)
    .values({
      userId: input.userId,
      kind: input.kind,
      status: 'rejected',
      providerRef: input.providerRef ?? null,
      reviewedBy: input.reviewedBy ?? null,
      reviewedAt: new Date(),
    })
    .returning({ id: userVerifications.id });
  return row!.id;
}

/**
 * Lower a bidder's tier, deliberately — a document turned out to be forged, a
 * BVN came back to somebody else.
 *
 * Separate from `grantTier` on purpose: taking away someone's ability to bid is
 * not a side effect of recording a check, and the two should never be reachable
 * by the same accident.
 */
export async function revokeToTier(
  db: Database,
  input: { userId: string; tier: VerificationTier; kind: VerificationKind; reviewedBy: string },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(userVerifications).values({
      userId: input.userId,
      kind: input.kind,
      status: 'rejected',
      reviewedBy: input.reviewedBy,
      reviewedAt: new Date(),
    });
    await tx
      .update(users)
      .set({ verificationTier: input.tier, updatedAt: new Date() })
      .where(eq(users.id, input.userId));
  });
}

/**
 * Everything the bid path needs to know about a bidder, in one query.
 *
 * Returns `null` for a user that does not exist, rather than throwing: a stale
 * session pointing at a deleted user is an ordinary thing to happen, and the
 * caller should treat it as "not signed in", not as a server error.
 */
export async function readStanding(db: Database, userId: string): Promise<BidderStanding | null> {
  const [row] = await db
    .select({
      tier: users.verificationTier,
      status: users.status,
      ageConfirmedAt: users.ageConfirmedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (row === undefined) return null;
  return {
    tier: asTier(row.tier),
    status: row.status,
    ageConfirmed: row.ageConfirmedAt !== null,
  };
}

/**
 * Record that a bidder confirmed they are 18 or over.
 *
 * A timestamp rather than a boolean, because "when did they agree" is the
 * question that gets asked when a sale is disputed. Already-confirmed is left
 * alone: the first time is the one that counts.
 */
export async function confirmAge(db: Database, userId: string, at = new Date()): Promise<void> {
  await db
    .update(users)
    .set({ ageConfirmedAt: at, updatedAt: new Date() })
    .where(and(eq(users.id, userId), isNull(users.ageConfirmedAt)));
}

/** The checks on a bidder's record, newest first. For the account page. */
export async function listVerifications(
  db: Database,
  userId: string,
): Promise<readonly UserVerificationRow[]> {
  return db
    .select()
    .from(userVerifications)
    .where(eq(userVerifications.userId, userId))
    .orderBy(desc(userVerifications.createdAt));
}

/** The most recent check of one kind, whatever its outcome. */
export async function latestVerification(
  db: Database,
  userId: string,
  kind: VerificationKind,
): Promise<UserVerificationRow | null> {
  const [row] = await db
    .select()
    .from(userVerifications)
    .where(and(eq(userVerifications.userId, userId), eq(userVerifications.kind, kind)))
    .orderBy(desc(userVerifications.createdAt))
    .limit(1);
  return row ?? null;
}
