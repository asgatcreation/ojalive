/**
 * How the API learns who is bidding.
 *
 * It does not read the session cookie. The pages are served from one origin
 * and this API from another, and a WebSocket handshake to another origin does
 * not carry a cookie at all — so the web app, which owns the session, mints a
 * short-lived bearer token instead and the browser hands it over. One
 * mechanism for REST and for sockets, and no cookie-domain arrangement to get
 * wrong in production. ADR-0013.
 *
 * Two steps, and they are different questions:
 *
 * 1. **Who is this?** The token's signature, checked with no I/O at all.
 * 2. **May they bid, and how much?** Looked up afresh — through a thirty-second
 *    Redis cache — because the token says nothing about tiers or suspension
 *    and must not, since those change while it is still valid.
 */

import type { FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import {
  bearerToken,
  readBidToken,
  readStandingForSession,
  BidTokenError,
  type BidTokenSecret,
} from '@ojalive/auth';
import type { Database } from '@ojalive/db';
import type { BidderStanding } from '@ojalive/shared';

export interface Bidder {
  readonly userId: string;
  readonly sessionId: string;
  readonly standing: BidderStanding;
}

export type AuthFailure =
  /** No token at all. The caller is anonymous, not wrong. */
  | 'no_token'
  /** A token we did not sign, or one that has expired. */
  | 'bad_token'
  /** A well-formed token whose session has gone — signed out, or expired. */
  | 'stale_session';

export type AuthResult =
  | { readonly ok: true; readonly bidder: Bidder }
  | { readonly ok: false; readonly failure: AuthFailure };

export interface AuthDeps {
  readonly secret: BidTokenSecret;
  readonly redis: Redis;
  readonly db: Database;
}

/**
 * Resolve a bearer token into a bidder, or say why not.
 *
 * Takes the raw token rather than a request, so the socket handshake — which
 * has a handshake object and not a Fastify request — can call the same code.
 */
export async function bidderFromToken(
  deps: AuthDeps,
  token: string | null,
  nowMillis: number = Date.now(),
): Promise<AuthResult> {
  if (token === null) return { ok: false, failure: 'no_token' };

  let claims;
  try {
    claims = readBidToken(deps.secret, token, nowMillis);
  } catch (error: unknown) {
    if (error instanceof BidTokenError) return { ok: false, failure: 'bad_token' };
    throw error;
  }

  const standing = await readStandingForSession(
    deps.redis,
    deps.db,
    claims.userId,
    claims.sessionId,
    nowMillis,
  );
  if (standing === null) return { ok: false, failure: 'stale_session' };

  return { ok: true, bidder: { userId: claims.userId, sessionId: claims.sessionId, standing } };
}

export async function bidderFromRequest(
  deps: AuthDeps,
  request: FastifyRequest,
  nowMillis: number = Date.now(),
): Promise<AuthResult> {
  return bidderFromToken(deps, bearerToken(request.headers.authorization), nowMillis);
}

/** The status an HTTP caller gets for each failure. */
export const AUTH_STATUS: Readonly<Record<AuthFailure, number>> = {
  no_token: 401,
  bad_token: 401,
  stale_session: 401,
};
