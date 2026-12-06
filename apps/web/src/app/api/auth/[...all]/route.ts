/**
 * Every auth endpoint, served from this app's own origin.
 *
 * First-party, so the session cookie is a first-party cookie: a browser will
 * send it with an ordinary page request without any of the SameSite argument
 * that mounting auth on the API's port would have started. The API reads the
 * same session out of the same database (ADR-0012).
 *
 * The handler is built per request rather than at module scope. `next build`
 * imports this file to collect route data, and an instance built at import
 * time would need the secrets — and would refuse the console SMS sender under
 * `NODE_ENV=production` — in a CI job that is only compiling.
 */

import { auth } from '../../../../lib/auth';

export function GET(request: Request): Promise<Response> {
  return auth().handler(request);
}

export function POST(request: Request): Promise<Response> {
  return auth().handler(request);
}
