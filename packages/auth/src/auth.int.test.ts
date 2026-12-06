/**
 * The claim this slice exists to prove, against a real database:
 *
 * **Signing up, verifying a phone and earning a bidding limit works end to
 * end, and the limit the bid path will read is the one the tier says.**
 *
 * The auth instance here is the real one from `createAuth`, against real
 * Postgres. The only thing replaced is the SMS sender, which captures the code
 * instead of sending it — exactly what the console sender does in development,
 * only visible to the test.
 */

import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import {
  accounts,
  createDb,
  sessions,
  userVerifications,
  users,
  type Database,
  type DbHandle,
} from '@ojalive/db';
import { bidLimitKobo, mayBid, naira } from '@ojalive/shared';
import { createAuth, type Auth } from './auth.js';
import { EncryptionKey } from './encryption.js';
import type { OtpMessage, SmsSender } from './sms.js';
import { confirmAge, grantTier, listVerifications, readStanding, revokeToTier } from './tiers.js';

const TEST_DATABASE_URL =
  process.env['TEST_DATABASE_URL'] ??
  process.env['DATABASE_URL'] ??
  'postgresql://ojalive:ojalive@localhost:55436/ojalive';

const suffix = randomUUID().slice(0, 8);
const key = EncryptionKey.fromHex(EncryptionKey.generate());

/** Every code we would have sent, newest last. */
const sent: OtpMessage[] = [];
const capturingSms: SmsSender = {
  name: 'capture',
  send: (message) => {
    sent.push(message);
    return Promise.resolve();
  },
};

let handle: DbHandle;
let db: Database;
let auth: Auth;
const createdUserIds: string[] = [];

/** A Nigerian mobile that belongs to nobody: 0801 is not an allocated prefix. */
function freshNumber(n: number): string {
  return `+23480${String(30_000_000 + n).padStart(8, '0')}`;
}

async function signUp(label: string): Promise<{ id: string; headers: Headers }> {
  const email = `${label}-${suffix}@example.test`;
  const response = await auth.api.signUpEmail({
    body: { email, password: 'a-long-enough-password', name: `Test ${label}` },
    returnHeaders: true,
  });
  const id = response.response.user.id;
  createdUserIds.push(id);

  // The session cookie, exactly as a browser would send it back.
  const setCookie = response.headers.get('set-cookie') ?? '';
  const headers = new Headers({ cookie: setCookie.split(';')[0] ?? '' });
  return { id, headers };
}

beforeAll(() => {
  handle = createDb({ url: TEST_DATABASE_URL, max: 5 });
  db = handle.db;
  auth = createAuth({
    db: handle,
    baseUrl: 'http://localhost:3001',
    secret: 'a-test-secret-that-is-long-enough-to-be-accepted',
    encryptionKey: key,
    sms: capturingSms,
  });
});

afterAll(async () => {
  if (createdUserIds.length > 0) {
    await db.delete(userVerifications).where(inArray(userVerifications.userId, createdUserIds));
    await db.delete(sessions).where(inArray(sessions.userId, createdUserIds));
    await db.delete(accounts).where(inArray(accounts.userId, createdUserIds));
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  await handle.close();
});

describe('signing up', () => {
  it('creates a row in our own users table, not a second identity table', async () => {
    const { id } = await signUp('ours');

    const [row] = await db.select().from(users).where(eq(users.id, id));
    expect(row).toBeDefined();
    expect(row?.displayName).toBe('Test ours');
    expect(row?.verificationTier).toBe(0);
    expect(row?.status).toBe('active');
    expect(row?.isBot).toBe(false);
  });

  it('stores the password as an account row and never in plain text', async () => {
    const { id } = await signUp('password');
    const [account] = await db.select().from(accounts).where(eq(accounts.userId, id));
    expect(account?.providerId).toBe('credential');
    expect(account?.password).not.toBeNull();
    expect(account?.password).not.toContain('a-long-enough-password');
  });

  it('gives a session that getSession can read back', async () => {
    const { id, headers } = await signUp('session');
    const session = await auth.api.getSession({ headers });
    expect(session?.user.id).toBe(id);
  });

  it('refuses a password under ten characters', async () => {
    await expect(
      auth.api.signUpEmail({
        body: { email: `short-${suffix}@example.test`, password: 'short', name: 'Short' },
      }),
    ).rejects.toThrow();
  });
});

describe('age confirmation', () => {
  it('is not assumed, and is recorded with a timestamp', async () => {
    const { id } = await signUp('age');

    const before = await readStanding(db, id);
    expect(before?.ageConfirmed).toBe(false);

    await confirmAge(db, id);
    const after = await readStanding(db, id);
    expect(after?.ageConfirmed).toBe(true);
  });

  it('keeps the first confirmation rather than moving it', async () => {
    const { id } = await signUp('age-twice');
    const first = new Date('2026-01-01T09:00:00.000Z');
    await confirmAge(db, id, first);
    await confirmAge(db, id, new Date('2026-06-01T09:00:00.000Z'));

    const [row] = await db.select({ at: users.ageConfirmedAt }).from(users).where(eq(users.id, id));
    expect(row?.at?.toISOString()).toBe(first.toISOString());
  });
});

describe('verifying a phone earns tier 1', () => {
  it('sends a code, accepts it, and raises the tier', async () => {
    const { id, headers } = await signUp('phone');
    const phoneNumber = freshNumber(1);

    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber }, headers });
    const message = sent.at(-1);
    expect(message?.phoneNumber).toBe(phoneNumber);
    expect(message?.code).toMatch(/^\d{6}$/);

    const before = await readStanding(db, id);
    expect(before?.tier).toBe(0);

    await auth.api.verifyPhoneNumber({
      body: { phoneNumber, code: message!.code, updatePhoneNumber: true },
      headers,
    });

    const after = await readStanding(db, id);
    expect(after?.tier).toBe(1);

    const [row] = await db
      .select({ phone: users.phone, verified: users.phoneVerified })
      .from(users)
      .where(eq(users.id, id));
    expect(row?.phone).toBe(phoneNumber);
    expect(row?.verified).toBe(true);
  });

  it('leaves evidence behind, not just a number in a column', async () => {
    const { id, headers } = await signUp('phone-evidence');
    const phoneNumber = freshNumber(2);
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber }, headers });
    await auth.api.verifyPhoneNumber({
      body: { phoneNumber, code: sent.at(-1)!.code, updatePhoneNumber: true },
      headers,
    });

    const checks = await listVerifications(db, id);
    expect(checks).toHaveLength(1);
    expect(checks[0]).toMatchObject({ kind: 'phone_otp', status: 'approved' });
    expect(checks[0]?.reviewedAt).not.toBeNull();
  });

  it('refuses the wrong code and leaves the tier alone', async () => {
    const { id, headers } = await signUp('phone-wrong');
    const phoneNumber = freshNumber(3);
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber }, headers });

    await expect(
      auth.api.verifyPhoneNumber({ body: { phoneNumber, code: '000000' }, headers }),
    ).rejects.toThrow();

    expect((await readStanding(db, id))?.tier).toBe(0);
  });

  it('refuses a number that is not a Nigerian mobile', async () => {
    const { headers } = await signUp('phone-foreign');
    await expect(
      auth.api.sendPhoneNumberOTP({ body: { phoneNumber: '+447700900000' }, headers }),
    ).rejects.toThrow();
  });
});

describe('tiers and the bidding limit', () => {
  it('raises the tier and records the evidence in one go', async () => {
    const { id } = await signUp('tier-id');
    const result = await grantTier(db, key, {
      userId: id,
      kind: 'id_document',
      payload: 'NIN 12345678901',
      providerRef: 'manual-review-1',
    });

    expect(result).toMatchObject({ tier: 2, raised: true });
    const [check] = await listVerifications(db, id);
    expect(check?.kind).toBe('id_document');
    // Encrypted before it reached Postgres: the row must not contain it.
    expect(check?.payloadEncrypted).not.toBeNull();
    expect(check?.payloadEncrypted).not.toContain('12345678901');
    expect(check?.payloadEncrypted?.startsWith('v1.')).toBe(true);
  });

  it('never lowers a tier by recording a lesser check', async () => {
    const { id } = await signUp('tier-no-drop');
    await grantTier(db, key, { userId: id, kind: 'bvn', payload: '22123456789' });
    const second = await grantTier(db, key, { userId: id, kind: 'phone_otp' });

    expect(second).toMatchObject({ tier: 3, raised: false });
    expect((await readStanding(db, id))?.tier).toBe(3);
    // The lesser check is still recorded, because it happened.
    expect(await listVerifications(db, id)).toHaveLength(2);
  });

  it('lowers a tier only when asked to, deliberately', async () => {
    const { id } = await signUp('tier-revoke');
    const staff = await signUp('tier-staff');
    await grantTier(db, key, { userId: id, kind: 'bvn', payload: '22123456789' });

    await revokeToTier(db, { userId: id, tier: 1, kind: 'bvn', reviewedBy: staff.id });
    expect((await readStanding(db, id))?.tier).toBe(1);
  });

  /**
   * The point of the whole slice: the limit a page shows and the limit the bid
   * path will enforce come from the same function, reading the same row.
   */
  it('gives the bid path an answer that matches the tier', async () => {
    const { id, headers } = await signUp('limit');
    await confirmAge(db, id);

    const phoneNumber = freshNumber(4);
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber }, headers });
    await auth.api.verifyPhoneNumber({
      body: { phoneNumber, code: sent.at(-1)!.code, updatePhoneNumber: true },
      headers,
    });

    const standing = await readStanding(db, id);
    expect(standing).not.toBeNull();
    expect(bidLimitKobo(standing!.tier)).toBe(naira(500_000));
    expect(mayBid(standing!, naira(400_000))).toEqual({ allowed: true });
    expect(mayBid(standing!, naira(900_000))).toMatchObject({
      allowed: false,
      refusal: 'above_tier_limit',
      tierNeeded: 2,
    });

    await grantTier(db, key, { userId: id, kind: 'bvn', payload: '22123456789' });
    const raised = await readStanding(db, id);
    expect(mayBid(raised!, naira(4_000_000_000))).toEqual({ allowed: true });
  });

  it('refuses a suspended bidder whatever their tier', async () => {
    const { id } = await signUp('suspended');
    await confirmAge(db, id);
    await grantTier(db, key, { userId: id, kind: 'bvn', payload: '22123456789' });
    await db.update(users).set({ status: 'suspended' }).where(eq(users.id, id));

    const standing = await readStanding(db, id);
    expect(mayBid(standing!, naira(1_000))).toEqual({
      allowed: false,
      refusal: 'account_suspended',
    });
  });

  it('reports nothing for a user that does not exist', async () => {
    expect(await readStanding(db, randomUUID())).toBeNull();
  });
});
