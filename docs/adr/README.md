# Architecture Decision Records

One short file per decision that would be expensive to reverse or confusing to
inherit. Format: context, decision, why, alternatives considered, consequences.

| ADR                                                    | Decision                                                              | Status   |
| ------------------------------------------------------ | --------------------------------------------------------------------- | -------- |
| [0001](0001-redis-lua-serialisation-postgres-truth.md) | Redis Lua as the serialisation point, Postgres as the source of truth | Accepted |
| [0002](0002-single-region-london.md)                   | Deploy everything in London, not Johannesburg                         | Accepted |
| [0003](0003-drizzle-over-prisma.md)                    | Drizzle, not Prisma                                                   | Accepted |
| [0004](0004-typescript-6-not-7.md)                     | TypeScript 6, not 7                                                   | Accepted |
| [0005](0005-append-only-log-rebuildable-projection.md) | Append-only bid log with a rebuildable projection                     | Accepted |
| [0006](0006-socketio-redis-adapter-own-resync.md)      | Socket.IO redis-adapter plus our own sequence resync                  | Accepted |
| [0007](0007-tie-breaking-and-order-independence.md)    | Ties go to the earlier maximum, and what order independence claims    | Accepted |
| [0008](0008-per-lot-streams-for-persistence.md)        | One Redis Stream per lot, drained by a consumer group                 | Accepted |
| [0009](0009-deltas-by-tailing-the-stream.md)           | Broadcast deltas by tailing each lot's stream (amends 0006)           | Accepted |
| [0010](0010-category-schemas-are-data.md)              | Category schemas and rules are data, not code                         | Accepted |
| [0011](0011-type-and-tokens.md)                        | Self-hosted type, and colour through a semantic token layer           | Accepted |
| [0012](0012-one-identity-table-auth-in-the-web-app.md) | One identity table; auth in the web app, sessions read by the API     | Accepted |
| [0013](0013-bid-tokens-and-the-standing-cache.md)      | Short-lived bid tokens, and a 30-second standing cache (amends 0012)  | Accepted |
