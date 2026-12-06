'use server';

/**
 * The few account things that must happen on the server.
 *
 * Each one re-reads the session from the request's own cookies. A server action
 * is an HTTP endpoint with a nicer calling convention, so it is a boundary like
 * any other: it may not take a user id as an argument, because then anybody
 * could pass somebody else's.
 */

import { headers } from 'next/headers';
import { confirmAge } from '@ojalive/auth';
import { auth, db } from '../../lib/auth';

export type ActionResult = { readonly ok: true } | { readonly ok: false; readonly message: string };

async function signedInUserId(): Promise<string | null> {
  const session = await auth().api.getSession({ headers: await headers() });
  return session?.user.id ?? null;
}

/**
 * Record that the signed-in bidder confirmed they are 18 or over.
 *
 * Called straight after sign-up. Doing it here rather than passing a flag to
 * `signUp` means the timestamp is written against a session that exists, by a
 * request that carries that session's cookie.
 */
export async function confirmAgeAction(): Promise<ActionResult> {
  const userId = await signedInUserId();
  if (userId === null) return { ok: false, message: 'You are not signed in.' };
  await confirmAge(db().db, userId);
  return { ok: true };
}

/** Sign out everywhere this session is, and send the browser home. */
export async function signOutAction(): Promise<ActionResult> {
  await auth().api.signOut({ headers: await headers() });
  return { ok: true };
}
