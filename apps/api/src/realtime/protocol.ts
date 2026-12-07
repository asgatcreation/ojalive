/**
 * The socket protocol, validated with zod like any other boundary.
 *
 * Watching is anonymous: anybody may open a lot page and see the price move,
 * and requiring a sign-in to look at an auction would be a strange sort of
 * auction house. Bidding is not. A socket that wants to bid presents a
 * short-lived token in its handshake, and the identity it proves is pinned to
 * the connection for its lifetime — the client cannot send a user id, and
 * nothing in these payloads carries one. ADR-0013.
 */

import { z } from 'zod';
import type { PublicLotEvent, PublicLotSnapshot } from '@ojalive/live';
import type { BidAck } from '../routes/bids.js';

/** Client to server. */
export const CLIENT_EVENTS = {
  watch: 'lot:watch',
  unwatch: 'lot:unwatch',
  resync: 'lot:resync',
  time: 'clock:time',
  /** Place a bid. Needs a handshake token; the payload carries no identity. */
  bid: 'lot:bid',
} as const;

/** Server to client. */
export const SERVER_EVENTS = {
  /** One accepted bid, buy-now or close. Carries `seq`. */
  delta: 'lot:delta',
  /** The whole lot: on watch, and whenever deltas cannot bridge the gap. */
  snapshot: 'lot:snapshot',
  /** How many people are watching this lot right now. */
  watchers: 'lot:watchers',
  /** Something the client asked for that cannot be done. */
  problem: 'lot:problem',
} as const;

export const watchPayloadSchema = z.object({
  lotId: z.string().uuid(),
  /** The last seq this client has already applied, if it is reconnecting. */
  fromSeq: z.number().int().nonnegative().optional(),
});

export const unwatchPayloadSchema = z.object({ lotId: z.string().uuid() });

export const resyncPayloadSchema = z.object({
  lotId: z.string().uuid(),
  fromSeq: z.number().int().nonnegative(),
});

export const timePayloadSchema = z.object({
  /** The client's clock when it sent this, echoed back untouched. */
  t0: z.number().int().nonnegative(),
});

export type WatchPayload = z.infer<typeof watchPayloadSchema>;
export type ResyncPayload = z.infer<typeof resyncPayloadSchema>;
export type TimePayload = z.infer<typeof timePayloadSchema>;

/**
 * The reply to a clock exchange (design doc §7.6).
 *
 * The client sends `t0`, notes `t3` when the reply lands, and takes the median
 * offset over several samples. It then draws its countdown against server time.
 * It never decides that a lot has closed — it waits to be told.
 */
export interface TimeReply {
  readonly t0: number;
  readonly t1: number;
}

export type ResyncReply =
  /** Here are the events you missed. */
  | { readonly kind: 'deltas'; readonly events: readonly PublicLotEvent[] }
  /**
   * You were away longer than the stream's retention window, so start again
   * from this snapshot. Cheaper for the client than thousands of deltas, and
   * the only honest answer when the events are genuinely gone from Redis.
   */
  | { readonly kind: 'snapshot'; readonly snapshot: PublicLotSnapshot }
  | { readonly kind: 'unknown_lot' };

/**
 * A bid, as a socket sends it.
 *
 * Note what is **not** here: a user id. It comes from the handshake token and
 * nowhere else, because a field a client can fill in is a field a client can
 * lie about, and the whole point of this milestone was to stop taking a
 * bidder's word for who they are.
 *
 * `maxKobo` is a decimal string of whole kobo. A JSON number cannot hold a
 * large naira amount in kobo without losing precision.
 */
export const bidPayloadSchema = z.object({
  lotId: z.string().uuid(),
  maxKobo: z.string().regex(/^[1-9]\d{0,17}$/),
  idempotencyKey: z.string().min(8).max(100),
});

export type BidPayload = z.infer<typeof bidPayloadSchema>;

/**
 * What the server answers a bid with.
 *
 * `rejected` is a normal answer, not a failure: it carries an enumerated
 * reason the bidder can act on, and we count them as a metric.
 */
export type BidReply =
  | { readonly kind: 'accepted'; readonly ack: BidAck }
  | { readonly kind: 'replayed'; readonly ack: BidAck }
  | {
      readonly kind: 'rejected';
      readonly reason: string;
      readonly message: string | null;
      readonly nextAcceptableKobo?: string;
    }
  /** No token on the handshake, or one that has expired. Reconnect with a new one. */
  | { readonly kind: 'unauthenticated'; readonly reason: string }
  | { readonly kind: 'bad_request' };

export function lotRoom(lotId: string): string {
  return `lot:${lotId}`;
}
