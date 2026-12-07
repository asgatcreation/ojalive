import { baseEnvSchema, parseEnv } from '@ojalive/shared';
import { z } from 'zod';

const apiEnvSchema = baseEnvSchema.extend({
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  API_HOST: z.string().default('0.0.0.0'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  WEB_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  /**
   * Verifies the short-lived bid tokens the web app mints (ADR-0013). Both
   * processes must hold the same value, and changing it invalidates every
   * token in flight — which is at most ten minutes of them.
   */
  SOCKET_TOKEN_SECRET: z
    .string()
    .min(32, 'SOCKET_TOKEN_SECRET must be at least 32 characters — see .env.example'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function loadApiEnv(source: Record<string, string | undefined> = process.env): ApiEnv {
  return parseEnv(apiEnvSchema, source);
}
