import 'server-only';

/**
 * The web app's one auth instance, and its one database handle.
 *
 * Both are module-level singletons. Next.js can import a module into several
 * runtimes, and a connection pool per import would exhaust Postgres in an
 * afternoon, so the handles are created lazily and kept.
 */

import {
  createAuth,
  consoleSmsSender,
  EncryptionKey,
  type Auth,
  type SmsSender,
} from '@ojalive/auth';
import { forgetStanding } from '@ojalive/auth';
import { createDb, type DbHandle } from '@ojalive/db';
import { webEnv } from './env';
import { redis } from './redis';

let dbHandle: DbHandle | null = null;
let authInstance: Auth | null = null;

export function db(): DbHandle {
  const env = webEnv();
  dbHandle ??= createDb({ url: env.DATABASE_URL });
  return dbHandle;
}

/**
 * Pick where a one-time code goes.
 *
 * The console sender is refused outside development rather than merely
 * discouraged: a verification code in a production log is a verification code
 * anyone with log access can use, and the cost of getting this wrong is an
 * account takeover, not a missing SMS.
 */
function smsSender(): SmsSender {
  const env = webEnv();
  if (env.SMS_PROVIDER === 'console') {
    if (env.NODE_ENV === 'production') {
      throw new Error(
        'SMS_PROVIDER=console writes verification codes to the log and is refused in production. ' +
          'Set SMS_PROVIDER=termii and supply TERMII_API_KEY.',
      );
    }
    // `console.warn` and not `console.info`: the project's lint rule allows only
    // warn and error, and a verification code on a developer's terminal is in
    // fact something to be slightly uneasy about.
    return consoleSmsSender((line) => {
      console.warn(line);
    });
  }

  // Termii arrives with the notification work in milestone 8. Failing here is
  // better than a sender that silently drops every code.
  throw new Error('SMS_PROVIDER=termii is not wired up yet; see docs/PROGRESS.md');
}

export function auth(): Auth {
  if (authInstance !== null) return authInstance;
  const env = webEnv();
  authInstance = createAuth({
    db: db(),
    baseUrl: env.WEB_PUBLIC_URL,
    secret: env.AUTH_SECRET,
    encryptionKey: EncryptionKey.fromHex(env.FIELD_ENCRYPTION_KEY),
    sms: smsSender(),
    // The API and the socket server share the session, so their origin must be
    // trusted for the cookie checks better-auth makes on state-changing calls.
    trustedOrigins: [env.API_PUBLIC_URL],
    onTierChanged: async (userId) => {
      await forgetStanding(redis(), userId);
    },
  });
  return authInstance;
}
