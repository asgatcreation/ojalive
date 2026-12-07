import { describe, expect, it } from 'vitest';
import {
  BID_TOKEN_SECONDS,
  BidTokenError,
  BidTokenSecret,
  bearerToken,
  mintBidToken,
  readBidToken,
} from './bid-token.js';

const secret = BidTokenSecret.fromString(BidTokenSecret.generate());
const other = BidTokenSecret.fromString(BidTokenSecret.generate());

const claims = {
  userId: '2f1b7c64-4a3f-4b6e-9a2f-2c7c2b8d9e10',
  sessionId: '8c9d0e1f-2a3b-4c5d-6e7f-8a9b0c1d2e3f',
};

describe('BidTokenSecret', () => {
  it('refuses a secret short enough to guess', () => {
    expect(() => BidTokenSecret.fromString('too-short')).toThrow(BidTokenError);
  });

  it('never reveals itself through string conversion', () => {
    expect(String(secret)).toBe('[BidTokenSecret]');
    expect(JSON.stringify({ secret })).toBe('{"secret":"[BidTokenSecret]"}');
  });
});

describe('mintBidToken and readBidToken', () => {
  it('round-trips the two ids', () => {
    const token = mintBidToken(secret, claims);
    expect(readBidToken(secret, token)).toMatchObject(claims);
  });

  it('carries nothing but the ids and an expiry', () => {
    // Deliberately checked: the day somebody adds the tier to this token, the
    // bid path stops re-reading it and a suspended bidder keeps bidding.
    const token = mintBidToken(secret, claims);
    expect(token.split('.')).toHaveLength(5);
    expect(Object.keys(readBidToken(secret, token)).sort()).toEqual([
      'expiresAtMillis',
      'sessionId',
      'userId',
    ]);
  });

  it('expires ten minutes after it was minted', () => {
    const now = 1_765_000_000_000;
    const token = mintBidToken(secret, claims, now);
    expect(readBidToken(secret, token, now + BID_TOKEN_SECONDS * 1_000 - 1)).toMatchObject(claims);
    expect(() => readBidToken(secret, token, now + BID_TOKEN_SECONDS * 1_000)).toThrow(/expired/);
  });

  it('refuses a token signed with another secret', () => {
    expect(() => readBidToken(other, mintBidToken(secret, claims))).toThrow(/not signed by us/);
  });

  it('refuses a token whose user id has been swapped', () => {
    const token = mintBidToken(secret, claims);
    const parts = token.split('.');
    parts[1] = '00000000-0000-4000-8000-000000000000';
    expect(() => readBidToken(secret, parts.join('.'))).toThrow(/not signed by us/);
  });

  it('refuses a token whose expiry has been pushed out', () => {
    const token = mintBidToken(secret, claims, 1_000);
    const parts = token.split('.');
    parts[3] = String(Number(parts[3]) + 86_400_000);
    expect(() => readBidToken(secret, parts.join('.'))).toThrow(/not signed by us/);
  });

  it.each([
    ['', 'empty'],
    ['nonsense', 'not a token at all'],
    ['v2.a.b.c.d', 'a version we do not issue'],
    ['v1.a.b.c', 'a part missing'],
    ['v1.a.b.c.d.e', 'a part too many'],
  ])('refuses %s (%s)', (token) => {
    expect(() => readBidToken(secret, token)).toThrow(BidTokenError);
  });

  it('refuses to mint a token whose fields would break the separator', () => {
    expect(() => mintBidToken(secret, { userId: 'a.b', sessionId: 'c' })).toThrow(/dot/);
  });

  it('mints a different token each time, because the expiry moves', () => {
    const first = mintBidToken(secret, claims, 1_000);
    const second = mintBidToken(secret, claims, 2_000);
    expect(first).not.toBe(second);
  });
});

describe('bearerToken', () => {
  it('reads the token out of the header', () => {
    expect(bearerToken('Bearer abc.def')).toBe('abc.def');
    expect(bearerToken('  Bearer abc.def  ')).toBe('abc.def');
  });

  it.each([undefined, '', 'abc.def', 'Basic abc', 'bearer abc'])(
    'returns null for %s',
    (header) => {
      expect(bearerToken(header)).toBeNull();
    },
  );
});
