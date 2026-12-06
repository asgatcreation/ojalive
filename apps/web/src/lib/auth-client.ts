'use client';

/**
 * The browser half of auth.
 *
 * Same origin as the pages, so there is no base URL to configure and no CORS.
 * The phone-number plugin is listed here as well as on the server because the
 * client needs its endpoints — `sendVerificationCode`, `verifyPhoneNumber` —
 * to exist on the typed client.
 */

import { createAuthClient } from 'better-auth/react';
import { phoneNumberClient } from 'better-auth/client/plugins';

export const authClient = createAuthClient({
  plugins: [phoneNumberClient()],
});

export const { signIn, signUp, signOut, useSession } = authClient;
