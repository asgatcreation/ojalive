/**
 * A fresh bid token for the signed-in bidder.
 *
 * The browser calls this before opening its socket, and again whenever the
 * token it holds is close to expiring. It is the only place a session cookie
 * is turned into something the API will accept, which is what keeps the API
 * free of any opinion about cookies. ADR-0013.
 */

import { headers } from 'next/headers';
import { BidTokenSecret, mintBidToken, BID_TOKEN_SECONDS } from '@ojalive/auth';
import { auth } from '../../../lib/auth';
import { webEnv } from '../../../lib/env';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const session = await auth().api.getSession({ headers: await headers() });
  if (session === null) {
    return Response.json({ error: 'not_signed_in' }, { status: 401 });
  }

  const secret = BidTokenSecret.fromString(webEnv().SOCKET_TOKEN_SECRET);
  const token = mintBidToken(secret, {
    userId: session.user.id,
    sessionId: session.session.id,
  });

  return Response.json(
    { token, expiresInSeconds: BID_TOKEN_SECONDS },
    // Never cached, never stored by a proxy: this is a credential, even a
    // short-lived one.
    { headers: { 'cache-control': 'no-store' } },
  );
}
