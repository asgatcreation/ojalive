/**
 * Placing a bid, authenticated, against the real stores — and over a real
 * socket as well as over HTTP.
 *
 * The claim this slice exists to prove: **a bid is accepted only from somebody
 * we can name, only up to what their verification allows, and the two ways in
 * agree on every answer.** The REST route and the socket handler call the same
 * function, and these tests check both so that a rule added to one and not the
 * other cannot survive.
 */

import { createServer, type Server as HttpServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect, type Socket as ClientSocket } from 'socket.io-client';
import { Redis } from 'ioredis';
import { eq, inArray } from 'drizzle-orm';
import { naira } from '@ojalive/shared';
import { BidTokenSecret, forgetStanding, mintBidToken } from '@ojalive/auth';
import { createDb, sessions, users, type Database } from '@ojalive/db';
import { ensureLotState, ScriptRunner, type LiveContext } from '@ojalive/live';
import {
  cleanupLot,
  clearLotKeys,
  noSoftCloseRules,
  seedLot,
  TEST_DATABASE_URL,
  TEST_REDIS_URL,
  type SeededLot,
} from '@ojalive/live/int-support';
import { buildApp, type OjaLiveApp } from '../app.js';
import { loadApiEnv } from '../env.js';
import { createRealtime, type Realtime } from '../realtime/server.js';
import { CLIENT_EVENTS, type BidReply } from '../realtime/protocol.js';
import type { RealtimeLogger } from '../realtime/logging.js';
import type { AuthDeps } from '../auth.js';

const SECRET = 'a-test-socket-token-secret-of-sufficient-length';
const secret = BidTokenSecret.fromString(SECRET);

const quiet: RealtimeLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

let app: OjaLiveApp;
let db: Database;
let closeDb: () => Promise<void>;
let redis: Redis;
let live: LiveContext;
let auth: AuthDeps;
let http: HttpServer;
let realtime: Realtime;
let port: number;

const createdUserIds: string[] = [];
const clients: ClientSocket[] = [];

interface TestBidder {
  readonly userId: string;
  readonly sessionId: string;
  readonly token: string;
}

/**
 * A bidder with a real session row, because that is what the standing lookup
 * joins against: a token whose session has gone must stop working, and a test
 * that faked the session would never notice if it did not.
 */
async function makeBidder(options: {
  tier: number;
  status?: 'active' | 'suspended' | 'closed';
  ageConfirmed?: boolean;
  sessionExpiresAt?: Date;
}): Promise<TestBidder> {
  const suffix = randomUUID().slice(0, 8);
  const [user] = await db
    .insert(users)
    .values({
      displayName: `Bid test ${suffix}`,
      email: `bid-test-${suffix}@example.test`,
      verificationTier: options.tier,
      status: options.status ?? 'active',
      ageConfirmedAt: options.ageConfirmed === false ? null : new Date(),
    })
    .returning({ id: users.id });
  if (user === undefined) throw new Error('Could not seed a bidder');
  createdUserIds.push(user.id);

  const [session] = await db
    .insert(sessions)
    .values({
      userId: user.id,
      token: `test-session-${suffix}`,
      expiresAt: options.sessionExpiresAt ?? new Date(Date.now() + 86_400_000),
    })
    .returning({ id: sessions.id });
  if (session === undefined) throw new Error('Could not seed a session');

  return {
    userId: user.id,
    sessionId: session.id,
    token: mintBidToken(secret, { userId: user.id, sessionId: session.id }),
  };
}

async function openLot(): Promise<SeededLot> {
  const seeded = await seedLot(db, { bidders: 0, rules: noSoftCloseRules, reserveNaira: 58_000 });
  await clearLotKeys(redis, seeded.lotId);
  await ensureLotState(live, seeded.lotId);
  return seeded;
}

function bid(
  lotId: string,
  token: string | null,
  body: Record<string, unknown>,
): Promise<{ statusCode: number; body: Record<string, unknown> }> {
  return app
    .inject({
      method: 'POST',
      url: `/lots/${lotId}/bids`,
      payload: body,
      headers: token === null ? {} : { authorization: `Bearer ${token}` },
    })
    .then((response) => ({
      statusCode: response.statusCode,
      body: response.json<Record<string, unknown>>(),
    }));
}

/** A socket that presents `token` at the handshake, or none at all. */
function client(token: string | null): ClientSocket {
  const socket = connect(`http://127.0.0.1:${String(port)}`, {
    path: '/socket',
    transports: ['websocket'],
    reconnection: false,
    ...(token === null ? {} : { auth: { token } }),
  });
  clients.push(socket);
  return socket;
}

function bidOverSocket(socket: ClientSocket, payload: Record<string, unknown>): Promise<BidReply> {
  return new Promise<BidReply>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('the socket never acknowledged the bid'));
    }, 10_000);
    socket.emit(CLIENT_EVENTS.bid, payload, (reply: BidReply) => {
      clearTimeout(timer);
      resolve(reply);
    });
  });
}

beforeAll(async () => {
  const handle = createDb({ url: TEST_DATABASE_URL, max: 5 });
  db = handle.db;
  closeDb = handle.close;
  redis = new Redis(TEST_REDIS_URL, { maxRetriesPerRequest: 3 });
  live = { db, redis, scripts: await ScriptRunner.create(redis) };
  auth = { secret, redis, db };

  const env = loadApiEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'error',
    DATABASE_URL: TEST_DATABASE_URL,
    REDIS_URL: TEST_REDIS_URL,
    SOCKET_TOKEN_SECRET: SECRET,
  });
  app = await buildApp({ env, isReady: () => true, live, redis, auth });

  http = createServer();
  realtime = createRealtime({
    httpServer: http,
    live,
    redis,
    logger: quiet,
    corsOrigins: ['http://localhost:3001'],
    presenceIntervalMillis: 10_000,
    auth,
  });
  await new Promise<void>((resolve) => {
    http.listen(0, '127.0.0.1', resolve);
  });
  const address = http.address();
  if (address === null || typeof address === 'string') throw new Error('No port');
  port = address.port;
});

afterAll(async () => {
  for (const socket of clients) socket.disconnect();
  await realtime.close();
  await new Promise<void>((resolve) => http.close(() => resolve()));
  await app.close();
  if (createdUserIds.length > 0) {
    await db.delete(sessions).where(inArray(sessions.userId, createdUserIds));
    await db.delete(users).where(inArray(users.id, createdUserIds));
  }
  redis.disconnect();
  await closeDb();
});

describe('who may bid at all', () => {
  it('refuses a request with no token', async () => {
    const seeded = await openLot();
    try {
      const response = await bid(seeded.lotId, null, {
        maxKobo: naira(60_000).toString(),
        idempotencyKey: 'no-token-1',
      });
      expect(response.statusCode).toBe(401);
      expect(response.body.error).toBe('no_token');
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  it('refuses a token signed by somebody else', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 2 });
    const forged = mintBidToken(
      BidTokenSecret.fromString('a-completely-different-secret-of-length'),
      { userId: bidder.userId, sessionId: bidder.sessionId },
    );
    try {
      const response = await bid(seeded.lotId, forged, {
        maxKobo: naira(60_000).toString(),
        idempotencyKey: 'forged-1',
      });
      expect(response.statusCode).toBe(401);
      expect(response.body.error).toBe('bad_token');
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  /**
   * The reason the session id is in the token at all. Signing out has to stop
   * a bid, and a token that only named the user would keep working for its
   * full ten minutes afterwards.
   */
  it('refuses a token whose session has been deleted', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 2 });
    await db.delete(sessions).where(eq(sessions.id, bidder.sessionId));
    try {
      const response = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(60_000).toString(),
        idempotencyKey: 'signed-out-1',
      });
      expect(response.statusCode).toBe(401);
      expect(response.body.error).toBe('stale_session');
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  it('refuses a token whose session has expired', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({
      tier: 2,
      sessionExpiresAt: new Date(Date.now() - 1_000),
    });
    try {
      const response = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(60_000).toString(),
        idempotencyKey: 'expired-1',
      });
      expect(response.statusCode).toBe(401);
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  it('refuses a malformed body before it looks at anything else', async () => {
    const seeded = await openLot();
    try {
      const response = await bid(seeded.lotId, null, { maxKobo: 60_000, idempotencyKey: 'x' });
      expect(response.statusCode).toBe(400);
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });
});

describe('what a tier allows', () => {
  it('accepts a bid from a verified bidder and says they lead', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 2 });
    try {
      const response = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(900_000).toString(),
        idempotencyKey: 'accepted-1',
      });
      expect(response.statusCode).toBe(200);
      expect(response.body.kind).toBe('accepted');

      const ack = response.body.ack as Record<string, unknown>;
      expect(ack.youLead).toBe(true);
      expect(ack.bidCount).toBe(1);
      // The lot opens at ₦50,000 and there is nobody to bid against, so a
      // maximum of ₦900,000 only moves the price to the opening price.
      expect(ack.priceKobo).toBe(naira(50_000).toString());
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  it('never returns any maximum to anybody', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 2 });
    try {
      const response = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(900_000).toString(),
        idempotencyKey: 'secret-1',
      });
      const serialised = JSON.stringify(response.body);
      expect(serialised).not.toContain(naira(900_000).toString());
      // Nor the reserve.
      expect(serialised).not.toContain(naira(58_000).toString());
      expect(serialised).not.toContain('leaderMax');
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  it('tells an unverified bidder to verify rather than that the lot is dear', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 0 });
    try {
      const response = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(60_000).toString(),
        idempotencyKey: 'tier-zero-1',
      });
      expect(response.statusCode).toBe(409);
      expect(response.body.reason).toBe('verification_required');
      expect(String(response.body.message)).toContain('phone');
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  it('refuses a phone-verified bidder above their cap, and says what would help', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 1 });
    try {
      const response = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(900_000).toString(),
        idempotencyKey: 'tier1-over',
      });
      expect(response.statusCode).toBe(409);
      expect(response.body.reason).toBe('above_tier_limit');
      expect(String(response.body.message)).toContain('ID');
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  it('lets the same bidder through just under the cap', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 1 });
    try {
      const response = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(500_000).toString(),
        idempotencyKey: 'tier1-under',
      });
      expect(response.statusCode).toBe(200);
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  it('refuses a bidder who has not confirmed their age', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 2, ageConfirmed: false });
    try {
      const response = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(60_000).toString(),
        idempotencyKey: 'age-check-1',
      });
      expect(response.statusCode).toBe(409);
      expect(response.body.reason).toBe('age_not_confirmed');
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });

  /**
   * The cache exists so the bid path stays off Postgres, and this is the test
   * that it cannot be used to keep bidding after being suspended.
   */
  it('stops a bidder suspended mid-sale, once their cached standing is dropped', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 2 });
    try {
      const first = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(900_000).toString(),
        idempotencyKey: 'suspend-1',
      });
      expect(first.statusCode).toBe(200);

      await db.update(users).set({ status: 'suspended' }).where(eq(users.id, bidder.userId));
      await forgetStanding(redis, bidder.userId);

      const second = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(1_000_000).toString(),
        idempotencyKey: 'suspend-2',
      });
      expect(second.statusCode).toBe(409);
      expect(second.body.reason).toBe('account_suspended');
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });
});

describe('idempotency', () => {
  it('replays the original outcome rather than bidding twice', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 2 });
    try {
      const key = `double-tap-${randomUUID()}`;
      const first = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(900_000).toString(),
        idempotencyKey: key,
      });
      const second = await bid(seeded.lotId, bidder.token, {
        maxKobo: naira(900_000).toString(),
        idempotencyKey: key,
      });

      expect(first.body.kind).toBe('accepted');
      expect(second.body.kind).toBe('replayed');
      const firstAck = first.body.ack as Record<string, unknown>;
      const secondAck = second.body.ack as Record<string, unknown>;
      expect(secondAck.seq).toBe(firstAck.seq);
      expect(secondAck.bidCount).toBe(1);
    } finally {
      await cleanupLot(db, redis, seeded);
    }
  });
});

describe('the same rules over a socket', () => {
  it('refuses a bid from a socket that presented no token', async () => {
    const seeded = await openLot();
    const socket = client(null);
    try {
      const reply = await bidOverSocket(socket, {
        lotId: seeded.lotId,
        maxKobo: naira(60_000).toString(),
        idempotencyKey: `socket-anon-${randomUUID()}`,
      });
      expect(reply.kind).toBe('unauthenticated');
    } finally {
      socket.disconnect();
      await cleanupLot(db, redis, seeded);
    }
  });

  it('accepts a bid from a socket that did', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 2 });
    const socket = client(bidder.token);
    try {
      const reply = await bidOverSocket(socket, {
        lotId: seeded.lotId,
        maxKobo: naira(900_000).toString(),
        idempotencyKey: `socket-ok-${randomUUID()}`,
      });
      expect(reply.kind).toBe('accepted');
      if (reply.kind !== 'accepted') return;
      expect(reply.ack.youLead).toBe(true);
      expect(JSON.stringify(reply)).not.toContain(naira(900_000).toString());
    } finally {
      socket.disconnect();
      await cleanupLot(db, redis, seeded);
    }
  });

  it('applies the tier cap over a socket exactly as over HTTP', async () => {
    const seeded = await openLot();
    const bidder = await makeBidder({ tier: 1 });
    const socket = client(bidder.token);
    try {
      const reply = await bidOverSocket(socket, {
        lotId: seeded.lotId,
        maxKobo: naira(900_000).toString(),
        idempotencyKey: `socket-cap-${randomUUID()}`,
      });
      expect(reply.kind).toBe('rejected');
      if (reply.kind !== 'rejected') return;
      expect(reply.reason).toBe('above_tier_limit');
    } finally {
      socket.disconnect();
      await cleanupLot(db, redis, seeded);
    }
  });

  it('ignores a user id the client tries to put in the payload', async () => {
    const seeded = await openLot();
    const mine = await makeBidder({ tier: 2 });
    const theirs = await makeBidder({ tier: 2 });
    const socket = client(mine.token);
    try {
      const reply = await bidOverSocket(socket, {
        lotId: seeded.lotId,
        maxKobo: naira(900_000).toString(),
        idempotencyKey: `socket-spoof-${randomUUID()}`,
        // There is no such field in the schema. If one is ever added, this
        // test is what notices.
        userId: theirs.userId,
      });
      expect(reply.kind).toBe('accepted');
      if (reply.kind !== 'accepted') return;
      // The bid was recorded against the token's owner, not the payload's.
      expect(reply.ack.youLead).toBe(true);
    } finally {
      socket.disconnect();
      await cleanupLot(db, redis, seeded);
    }
  });

  it('refuses a malformed payload', async () => {
    const socket = client(null);
    try {
      const reply = await bidOverSocket(socket, { lotId: 'not-a-uuid' });
      expect(reply.kind).toBe('bad_request');
    } finally {
      socket.disconnect();
    }
  });
});
