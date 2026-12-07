/**
 * Placing a bid over HTTP.
 *
 * The socket is the fast path, but this exists for the same reason the
 * read-only REST routes do: on a slow or filtered Nigerian mobile connection a
 * WebSocket sometimes simply will not establish, and a bidder on such a
 * connection should still be able to bid. Both paths run exactly the same
 * code — `placeBidForBidder` below — so there is no chance of one of them
 * growing a rule the other does not have.
 *
 * The order of the checks is deliberate and is the heart of this route:
 *
 * 1. **Who is this?** A signature check, no I/O.
 * 2. **May they bid at all, and this much?** `mayBid`, the same pure function
 *    the account page uses to draw the limit.
 * 3. **Is the bid itself good?** That is the engine's business, inside the Lua
 *    script, where concurrent bids become consecutive script runs.
 *
 * Steps 1 and 2 are about the person and step 3 is about the auction, and
 * mixing them is how a bidding system ends up with two opinions about who may
 * spend what.
 */

import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { placeBid, type LiveContext, type LiveResult, type LiveSnapshot } from '@ojalive/live';
import { bidLimitKobo, explainRefusal, mayBid, type Kobo } from '@ojalive/shared';
import type { Redis } from 'ioredis';
import { AUTH_STATUS, bidderFromRequest, type AuthDeps, type Bidder } from '../auth.js';

const lotParamsSchema = z.object({ lotId: z.string().uuid() });

/**
 * Money arrives as a decimal string of whole kobo, never a number: a JSON
 * number cannot hold a large naira amount in kobo without losing precision,
 * and a hammer price that is out by a fraction is a ledger that does not
 * balance.
 */
const koboSchema = z
  .string()
  .regex(/^[1-9]\d{0,17}$/, 'an amount is a whole number of kobo, as a string')
  .transform((value) => BigInt(value));

const bidBodySchema = z.object({
  maxKobo: koboSchema,
  /**
   * The client's own key for this bid. A double tap, a retry after a dropped
   * connection and a reconnect replay all carry the same one, and the engine
   * returns the original outcome rather than bidding twice.
   */
  idempotencyKey: z.string().min(8).max(100),
});

/** Stands in for "no limit" where the engine needs an integer. */
const NO_PRACTICAL_LIMIT: Kobo = 10n ** 18n;

/**
 * What a bidder is told immediately, before the broadcast reaches them.
 *
 * Only what the page needs to redraw: the new price, whether they are in
 * front, and whether their bid moved the clock. Two things are deliberately
 * absent — the leader's secret maximum, which must never leave the server, and
 * the leader's id, which the delta stream carries anyway and which nobody
 * needs in order to read their own acknowledgement.
 *
 * `youLead` rather than an id, because that is the question the bidder is
 * actually asking.
 */
export interface BidAck {
  readonly lotId: string;
  readonly seq: number;
  readonly priceKobo: string;
  readonly bidCount: number;
  readonly status: LiveSnapshot['status'];
  readonly endsAt: number;
  /** True when this bid pushed the closing time out through the soft close. */
  readonly extended: boolean;
  readonly reserveMet: boolean;
  readonly youLead: boolean;
  readonly serverTime: number;
}

export type BidOutcome =
  | { readonly kind: 'accepted'; readonly ack: BidAck }
  /** The same idempotency key as before; this is the ORIGINAL outcome. */
  | { readonly kind: 'replayed'; readonly ack: BidAck }
  | {
      readonly kind: 'rejected';
      readonly reason: string;
      readonly message: string | null;
      readonly nextAcceptableKobo?: string;
    };

function toAck(lotId: string, userId: string, snapshot: LiveSnapshot, nowMillis: number): BidAck {
  return {
    lotId,
    seq: snapshot.seq,
    priceKobo: snapshot.priceKobo.toString(),
    bidCount: snapshot.bidCount,
    status: snapshot.status,
    endsAt: snapshot.endsAt,
    extended: snapshot.extended,
    reserveMet: snapshot.reserveMet,
    youLead: snapshot.leaderUserId === userId,
    serverTime: nowMillis,
  };
}

/**
 * The one implementation, shared by this route and the socket handler.
 *
 * `bidLimitKobo` is passed down into the engine rather than enforced here
 * alone, because the engine also has to refuse a *proxy* bid that would carry
 * a bidder past their limit — a maximum of ₦400,000 is fine for a tier-1
 * bidder, and so is the lot climbing to ₦400,000, but the engine is the only
 * thing that knows both numbers at the moment the price moves.
 */
export async function placeBidForBidder(
  live: LiveContext,
  bidder: Bidder,
  input: { lotId: string; maxKobo: Kobo; idempotencyKey: string; source: 'web' | 'api' },
  nowMillis: number = Date.now(),
): Promise<BidOutcome> {
  const decision = mayBid(bidder.standing, input.maxKobo);
  if (!decision.allowed) {
    return {
      kind: 'rejected',
      reason: decision.refusal,
      message: explainRefusal(decision),
    };
  }

  // `null` means no limit, which the Lua script has no concept of: it compares
  // integers. A number far above any lot this house will ever sell says the
  // same thing in a form the script can use.
  const limit = bidLimitKobo(bidder.standing.tier) ?? NO_PRACTICAL_LIMIT;
  const result: LiveResult = await placeBid(
    live,
    {
      lotId: input.lotId,
      userId: bidder.userId,
      maxKobo: input.maxKobo,
      idempotencyKey: input.idempotencyKey,
      bidLimitKobo: limit,
      // The engine's other reason, `deposit_required`, arrives with deposits in
      // milestone 8. Today every limit a bidder can hit is a verification one.
      limitReason: 'verification_required',
      source: input.source,
    },
    nowMillis,
  );

  if (result.kind === 'no_state') {
    // `placeBid` rebuilds the state and retries once, so reaching here means
    // the lot genuinely has none. Treated as a rejection rather than a crash.
    return { kind: 'rejected', reason: 'auction_not_open', message: 'This lot is not open.' };
  }

  if (result.kind === 'rejected') {
    return {
      kind: 'rejected',
      reason: result.rejection.reason,
      message: null,
      ...(result.rejection.nextAcceptableKobo === undefined
        ? {}
        : { nextAcceptableKobo: result.rejection.nextAcceptableKobo.toString() }),
    };
  }

  return {
    kind: result.kind,
    ack: toAck(input.lotId, bidder.userId, result.snapshot, nowMillis),
  };
}

export interface BidRoutesOptions {
  readonly live: LiveContext;
  readonly redis: Redis;
  readonly auth: AuthDeps;
}

export function registerBidRoutes(app: FastifyInstance, options: BidRoutesOptions): void {
  const { live, auth } = options;

  app.post('/lots/:lotId/bids', async (request, reply) => {
    const params = lotParamsSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: 'bad_lot_id' });

    const body = bidBodySchema.safeParse(request.body);
    if (!body.success) {
      return reply.code(400).send({ error: 'bad_bid', detail: body.error.issues[0]?.message });
    }

    const who = await bidderFromRequest(auth, request);
    if (!who.ok) {
      return reply.code(AUTH_STATUS[who.failure]).send({ error: who.failure });
    }

    reply.header('cache-control', 'no-store');
    const outcome = await placeBidForBidder(live, who.bidder, {
      lotId: params.data.lotId,
      maxKobo: body.data.maxKobo,
      idempotencyKey: body.data.idempotencyKey,
      source: 'web',
    });

    // A rejection is a normal answer to a well-formed request, not a server
    // fault: 409 rather than 500, and the reason is enumerated so the client
    // can show its own wording and we can count them.
    if (outcome.kind === 'rejected') return reply.code(409).send(outcome);
    return outcome;
  });
}
