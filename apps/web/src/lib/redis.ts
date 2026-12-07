import 'server-only';

/**
 * The web app's one Redis connection.
 *
 * It exists for a single job: dropping a bidder's cached standing the moment
 * their tier changes, so a bidder who has just verified their phone can bid at
 * once rather than up to thirty seconds later. The cache would expire on its
 * own; this is the difference between "it works" and "it feels broken".
 */

import { Redis } from 'ioredis';
import { webEnv } from './env';

let client: Redis | null = null;

export function redis(): Redis {
  client ??= new Redis(webEnv().REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false });
  return client;
}
