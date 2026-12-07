/**
 * The web app's environment, validated at the boundary like any other input.
 *
 * Server-side only. Nothing here is prefixed `NEXT_PUBLIC_`, so none of it can
 * reach the browser bundle — which is the point, because two of these are
 * secrets.
 */

import { baseEnvSchema, parseEnv } from '@ojalive/shared';
import { z } from 'zod';

const webEnvSchema = baseEnvSchema.extend({
  /** Where the browser reaches this app. Sessions cookies are scoped to it. */
  WEB_PUBLIC_URL: z.string().url().default('http://localhost:3001'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  /** Signs session cookies. Rotating it signs everybody out, by design. */
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
  /**
   * Signs the short-lived bid tokens the API and the socket server verify
   * (ADR-0013). The API must hold the same value.
   */
  SOCKET_TOKEN_SECRET: z.string().min(32, 'SOCKET_TOKEN_SECRET must be at least 32 characters'),
  /** 64 hex characters. Encrypts ID and BVN payloads at rest. */
  FIELD_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'FIELD_ENCRYPTION_KEY must be 64 hex characters'),
  /**
   * Where a one-time code goes. `console` writes it to the server log and is
   * refused outside development; `termii` needs `TERMII_API_KEY`.
   */
  SMS_PROVIDER: z.enum(['console', 'termii']).default('console'),
  TERMII_API_KEY: z.string().optional(),
  TERMII_SENDER_ID: z.string().optional(),
});

export type WebEnv = z.infer<typeof webEnvSchema>;

/**
 * Parsed once per process and cached.
 *
 * Next.js imports a module more than once across its server runtimes, and
 * re-parsing is cheap, but a cached value means an error is reported once
 * rather than on every request that happens to touch it first.
 */
let cached: WebEnv | null = null;

export function webEnv(source: Record<string, string | undefined> = process.env): WebEnv {
  cached ??= parseEnv(webEnvSchema, source);
  return cached;
}
