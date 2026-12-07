# ADR-0013: Short-lived bid tokens, and a cached standing on the bid path

**Status:** accepted
**Date:** 2026-12-07
**Milestone:** 7 (the public site)
**Amends:** [ADR-0012](0012-one-identity-table-auth-in-the-web-app.md), part 2

## Context

ADR-0012 put authentication in the web app and said the API would read the same
session out of the same database. That turned out to be half an answer, and the
missing half is the part that matters.

The pages are served from one origin and the API and Socket.IO from another.
A session cookie scoped to the pages' origin is not sent to the API's origin,
and **a WebSocket handshake to another origin does not carry a cookie at all**.
So "read the same session" begs the question: the API never receives anything
to read it from.

There is a second problem underneath. A bid is meant to be one round trip to
Redis (design doc §8.4), and that is the project's headline claim. Authorising
a bid needs three facts — the verification tier, the account status, and
whether the session is still alive — and reading them from Postgres on every
bid would put a database round trip back in front of every bid on the busiest
lot in the country.

## Decision

### 1. The web app mints a short-lived bearer token; the API verifies it

`GET /api/bid-token` on the web app turns the session cookie into a token:

```
v1.<userId>.<sessionId>.<expiresAtMillis>.<hmac-sha256>
```

signed with `SOCKET_TOKEN_SECRET`, which both processes hold. The browser sends
it as `Authorization: Bearer …` to the REST bid route and as `auth.token` on the
socket handshake. **One mechanism for both**, and no cookie-domain arrangement
to get wrong in production.

The token proves _who_, and nothing else. It deliberately carries no tier, no
limit and no account status, because every one of those can change inside the
ten minutes it is valid for. The day somebody adds the tier to this token is the
day a suspended bidder keeps bidding — there is a test whose only job is to fail
if the token grows a field.

The **session id** is in there as well as the user id, so signing out stops a
bid. A token that named only the user would keep working for its full ten
minutes after the bidder signed out.

### 2. The bidder's standing is cached in Redis for thirty seconds

One query — `sessions` joined to `users` — answers all three facts at once, and
the answer is cached under `bidder:<userId>:<sessionId>:standing` for thirty
seconds. A bidder placing ten bids in the last minute of a lot pays for one.

Thirty seconds is the whole design of that number:

- **Short enough to matter.** Suspending an account or revoking a device stops
  that bidder within thirty seconds, with nobody having to go and purge a cache.
- **Long enough to work.** It covers the burst at the end of a lot, which is
  exactly when the database must not be in the way.

`forgetStanding` drops a bidder's cached standing immediately, and is called
when a verification raises their tier — otherwise somebody who has just verified
their phone would be told to verify their phone for another half minute. It is
an optimisation on top of the TTL, never the mechanism.

A **negative** answer is not cached. It is the cheap case anyway, and caching it
would lock a bidder out for thirty seconds after they signed back in.

### 3. Both ways in run the same function

`placeBidForBidder` is called by the REST route and by the socket handler, and
it does the three checks in this order:

1. **Who is this?** A signature check, no I/O.
2. **May they bid, and this much?** `mayBid`, the same pure function the account
   page uses to draw the limit.
3. **Is the bid itself good?** The engine's business, inside the Lua script,
   where concurrent bids become consecutive script runs.

Steps 1 and 2 are about the person; step 3 is about the auction. The socket
payload carries no user id at all, so there is nothing for a client to lie
about — and a test places a bid with a _different_ bidder's id in the payload to
prove it is ignored.

## Alternatives

- **Share the cookie across subdomains** (`.ojalive.com`). Works for REST,
  does nothing for the WebSocket handshake, and makes local development a
  special case.
- **Proxy every bid through the web app.** One more hop on the hottest path, and
  it puts the bidding code in two places.
- **A JWT carrying the tier.** No lookup at all, and wrong: a suspended bidder
  must stop bidding now, not when their token expires.
- **Read Postgres on every bid.** Correct and simple, and it gives away the
  service target this whole architecture exists to hit.

## Consequences

- There is a window, at most thirty seconds, in which a revoked session or a
  suspension has not yet taken effect on the bid path. That is a deliberate
  trade and it is written down here rather than discovered later. Anything that
  must be instant calls `forgetStanding`.
- A token lives for ten minutes. A client fetches a new one before it expires;
  if it does not, the next bid comes back `unauthenticated` and the client
  refetches and retries.
- `SOCKET_TOKEN_SECRET` must match between the web app and the API. Changing it
  invalidates every token in flight, which is at most ten minutes of them.
- The bid acknowledgement returns the new price, the bid count and whether the
  bidder now leads — never any maximum, and never the reserve. The full snapshot
  arrives over the delta stream like everybody else's.
