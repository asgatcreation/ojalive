import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

/*
 * This monorepo keeps one `.env` at the root, shared by the web app, the API
 * and the worker. Next only looks inside its own project directory, so the
 * root file is loaded here, before anything reads `process.env`.
 *
 * `process.loadEnvFile` is Node's own parser — the one behind `--env-file` —
 * so there is no dependency to add, and it leaves variables that are already
 * set alone, which is what makes a real deployment (where the platform
 * supplies them) behave the same as a laptop.
 */
const rootEnv = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The web app is deployed as a container on Fly, in the same region as the API.
  output: 'standalone',
  transpilePackages: ['@ojalive/shared'],
  // `pg` and `node:crypto` must stay on the server; they arrive through
  // @ojalive/auth and @ojalive/db, which no client component may import.
  serverExternalPackages: ['pg'],
  headers() {
    return Promise.resolve([
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ]);
  },
};

export default config;
