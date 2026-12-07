/**
 * The bidder's standing, cached in Redis so the bid path stays off Postgres.
 *
 * The whole claim of this project is that a bid is one round trip to Redis
 * (design doc §8.4). Authorising a bid needs three facts — the verification
 * tier, the account status, and whether the session is still alive — and
 * reading them from Postgres on every bid would put a database round trip back
 * in front of every bid on the busiest lot in the country.
 *
 * So they are cached for thirty seconds. That number is the whole design:
 *
 * - **Short enough to matter.** Suspending an account, or signing a device out,
 *   stops that bidder within thirty seconds without anybody having to find and
 *   purge a cache entry. For the cases where thirty seconds is too long, there
 *   is `forgetStanding`.
 * - **Long enough to work.** A bidder in the last minute of a lot might place
 *   ten bids; nine of them cost nothing.
 *
 * A session id is part of the key, not just the user id, because signing out
 * one device must not give the other devices a stale pass.
 */

import type { Redis } from 'ioredis';
import { and, eq, gt } from 'drizzle-orm';
import { sessions, users, type Database } from '@ojalive/db';
import type { BidderStanding, VerificationTier } from '@ojalive/shared';

export const STANDING_TTL_SECONDS = 30;

export class StandingError extends Error {}

function key(userId: string, sessionId: string): string {
  return `bidder:${userId}:${sessionId}:standing`;
}

function asTier(value: number): VerificationTier {
  if (value === 0 || value === 1 || value === 2 || value === 3) return value;
  throw new StandingError(`${String(value)} is not a verification tier`);
}

/** What the cache holds. `null` where the session is gone or the user is not there. */
interface CachedStanding {
  readonly tier: VerificationTier;
  readonly status: 'active' | 'suspended' | 'closed';
  readonly ageConfirmed: boolean;
}

/**
 * Read a bidder's standing for a live session, from Redis if it is there.
 *
 * Returns `null` when the session has expired or been revoked, or the user is
 * gone — which the caller must treat as "not signed in", not as an error. A
 * stale token pointing at a dead session is an ordinary thing to happen on a
 * mobile network.
 *
 * A negative answer is **not** cached: it is the cheap case anyway (one query
 * that returns nothing) and caching it would keep a bidder locked out for
 * thirty seconds after they signed back in.
 */
export async function readStandingForSession(
  redis: Redis,
  db: Database,
  userId: string,
  sessionId: string,
  nowMillis: number = Date.now(),
): Promise<BidderStanding | null> {
  const cacheKey = key(userId, sessionId);
  const cached = await redis.get(cacheKey);
  if (cached !== null) {
    const parsed = JSON.parse(cached) as CachedStanding;
    return { tier: parsed.tier, status: parsed.status, ageConfirmed: parsed.ageConfirmed };
  }

  // One query, one round trip: the session proves the token is still good and
  // the join brings back everything the bid needs to be authorised.
  const [row] = await db
    .select({
      tier: users.verificationTier,
      status: users.status,
      ageConfirmedAt: users.ageConfirmedAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.id, sessionId),
        eq(sessions.userId, userId),
        gt(sessions.expiresAt, new Date(nowMillis)),
      ),
    )
    .limit(1);

  if (row === undefined) return null;

  const standing: BidderStanding = {
    tier: asTier(row.tier),
    status: row.status,
    ageConfirmed: row.ageConfirmedAt !== null,
  };

  const value: CachedStanding = {
    tier: standing.tier,
    status: standing.status,
    ageConfirmed: standing.ageConfirmed,
  };
  await redis.set(cacheKey, JSON.stringify(value), 'EX', STANDING_TTL_SECONDS);
  return standing;
}

/**
 * Drop every cached standing for a bidder, across all their sessions.
 *
 * Called when a tier moves or an account is suspended, so the change is felt on
 * the next bid rather than up to thirty seconds later. It is an optimisation,
 * not the mechanism: if this is never called, the TTL still gets there.
 *
 * `SCAN` and not `KEYS`, because this runs on the same Redis that is carrying
 * the bids, and `KEYS` on a busy instance blocks everything.
 */
export async function forgetStanding(redis: Redis, userId: string): Promise<number> {
  const pattern = `bidder:${userId}:*:standing`;
  let cursor = '0';
  let removed = 0;
  do {
    const [next, found] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    cursor = next;
    if (found.length > 0) removed += await redis.del(...found);
  } while (cursor !== '0');
  return removed;
}
