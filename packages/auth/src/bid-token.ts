/**
 * The short-lived token that carries a bidder's identity to the API and to the
 * socket server (design doc §3.4, ADR-0013).
 *
 * A session cookie cannot do this job. The pages are served from one origin and
 * the API and Socket.IO from another, and a WebSocket handshake to another
 * origin does not carry the cookie at all. So the web app — which owns the
 * session — mints a token the bidder's browser hands to the API instead.
 *
 * The token proves **who**, and nothing else. It says nothing about tiers,
 * limits or whether the account is in good standing, because all of those can
 * change in the ten minutes it is valid for. The bid path looks those up for
 * itself, every time.
 *
 * Shape: `v1.<userId>.<sessionId>.<expiresAtMillis>.<signature>`, base64url,
 * HMAC-SHA-256 over the first four parts with `SOCKET_TOKEN_SECRET`. Signed and
 * not encrypted: the contents are two ids the bearer already knows, and the
 * only thing that matters is that they cannot be changed.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const PREFIX = 'v1';

/**
 * Ten minutes. Long enough that a bidder watching one lot never has to think
 * about it, short enough that a token lifted from a log or a proxy is useless
 * by the time anybody reads it. The real revocation lever is elsewhere: the
 * bid path re-reads the bidder's standing, so a suspension bites within
 * seconds whatever token is in flight.
 */
export const BID_TOKEN_SECONDS = 600;

export class BidTokenError extends Error {}

export interface BidTokenClaims {
  readonly userId: string;
  readonly sessionId: string;
  readonly expiresAtMillis: number;
}

export class BidTokenSecret {
  readonly #bytes: Buffer;

  private constructor(bytes: Buffer) {
    this.#bytes = bytes;
  }

  static fromString(value: string): BidTokenSecret {
    const trimmed = value.trim();
    if (trimmed.length < 32) {
      throw new BidTokenError('SOCKET_TOKEN_SECRET must be at least 32 characters');
    }
    return new BidTokenSecret(Buffer.from(trimmed, 'utf8'));
  }

  static generate(): string {
    return randomBytes(32).toString('hex');
  }

  get materialForHmac(): Buffer {
    return this.#bytes;
  }

  toString(): string {
    return '[BidTokenSecret]';
  }

  toJSON(): string {
    return '[BidTokenSecret]';
  }
}

function sign(secret: BidTokenSecret, body: string): string {
  return createHmac('sha256', secret.materialForHmac).update(body).digest('base64url');
}

export function mintBidToken(
  secret: BidTokenSecret,
  claims: { userId: string; sessionId: string },
  nowMillis: number = Date.now(),
): string {
  if (claims.userId.includes('.') || claims.sessionId.includes('.')) {
    // Both are UUIDs. If that ever stops being true, the separator has to
    // change too, and failing here is how we find out rather than minting a
    // token that parses into the wrong fields.
    throw new BidTokenError('A token field may not contain a dot');
  }
  const expiresAtMillis = nowMillis + BID_TOKEN_SECONDS * 1_000;
  const body = [PREFIX, claims.userId, claims.sessionId, String(expiresAtMillis)].join('.');
  return `${body}.${sign(secret, body)}`;
}

/**
 * Read a token, or throw.
 *
 * The signature is checked before the expiry, and compared in constant time.
 * Checking the expiry first would answer "is this signature's payload stale?"
 * for a payload nobody has yet shown us the right to read.
 */
export function readBidToken(
  secret: BidTokenSecret,
  token: string,
  nowMillis: number = Date.now(),
): BidTokenClaims {
  const parts = token.split('.');
  if (parts.length !== 5 || parts[0] !== PREFIX) {
    throw new BidTokenError('Not a bid token');
  }
  const [, userId, sessionId, expiresRaw, signature] = parts;
  const body = [PREFIX, userId, sessionId, expiresRaw].join('.');

  const expected = Buffer.from(sign(secret, body), 'utf8');
  const given = Buffer.from(signature!, 'utf8');
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    throw new BidTokenError('This token was not signed by us');
  }

  const expiresAtMillis = Number(expiresRaw);
  if (!Number.isSafeInteger(expiresAtMillis)) {
    throw new BidTokenError('This token has no usable expiry');
  }
  if (nowMillis >= expiresAtMillis) {
    throw new BidTokenError('This token has expired');
  }

  return { userId: userId!, sessionId: sessionId!, expiresAtMillis };
}

/** `Authorization: Bearer <token>` → the token, or `null`. */
export function bearerToken(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer (.+)$/.exec(header.trim());
  return match === null ? null : match[1]!;
}
