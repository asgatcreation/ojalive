/**
 * The Postgres schema — the source of truth (design doc §6).
 *
 * This milestone lands the bidding slice only: people, sales, lots, the
 * append-only `bid_events` log, the rebuildable `lot_state` projection and
 * `lot_closures`. Categories arrive in milestone 6 and money in milestone 8, as
 * separate migrations, expand-then-contract.
 *
 * Two rules hold everywhere in here:
 *
 * - **Money is `bigint` kobo.** Drizzle's `mode: 'bigint'` hands JavaScript a
 *   `bigint`, which is the same `Kobo` type the engine uses. No floats, ever.
 * - **Timestamps are `timestamptz` in UTC.** Africa/Lagos is a display concern.
 */

import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { CategoryRulesDocument, CategorySchemaDocument } from '@ojalive/categories';
import type { StoredLotRules } from './rules.js';

const createdAt = timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const userStatus = pgEnum('user_status', ['active', 'suspended', 'closed']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    displayName: text('display_name').notNull(),
    email: text('email'),
    phone: text('phone'),
    /**
     * Never written by us. `better-auth` stores a credential as a row in
     * `accounts` with `provider_id = 'credential'`, which is where its hashing
     * and its rotation live. The column stays because milestone 4's seeded bots
     * predate auth and because dropping a column is the contract half of
     * expand-then-contract; it is dropped once nothing reads it.
     */
    passwordHash: text('password_hash'),
    isBot: boolean('is_bot').notNull().default(false),
    ageConfirmedAt: timestamp('age_confirmed_at', { withTimezone: true }),
    /** 0 browse, 1 phone OTP, 2 ID document, 3 BVN. Drives the bid limit. */
    verificationTier: smallint('verification_tier').notNull().default(0),
    status: userStatus('status').notNull().default('active'),
    /* --- the columns `better-auth` needs on its `user` model --- */
    emailVerified: boolean('email_verified').notNull().default(false),
    phoneVerified: boolean('phone_verified').notNull().default(false),
    image: text('image'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt,
  },
  (table) => [
    uniqueIndex('users_email_key').on(table.email),
    uniqueIndex('users_phone_key').on(table.phone),
  ],
);

/*
 * ---------------------------------------------------------------------------
 * Auth (design doc §6.1, ADR-0012)
 *
 * These three tables are `better-auth`'s, mapped onto our own naming: plural
 * table names, snake_case columns, `uuid` keys. They are declared here rather
 * than generated into a second file so that one migration history covers the
 * whole database and `users` keeps the foreign keys that `bid_events`,
 * `lot_state` and `lots` already point at. ADR-0012 explains why a bidder's
 * identity is not allowed to live in a second table.
 * ---------------------------------------------------------------------------
 */

/**
 * A signed-in session. Also the device list a bidder can review and revoke: a
 * session carries the address and user agent it was created from.
 */
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The opaque value in the cookie. Never logged. */
    token: text('token').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt,
  },
  (table) => [
    uniqueIndex('sessions_token_key').on(table.token),
    index('sessions_user_idx').on(table.userId),
  ],
);

/**
 * One row per way of signing in: a password (`provider_id = 'credential'`), or
 * an OAuth provider later. A user may have several.
 */
export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    /** The password hash, for the credential provider. Never logged. */
    password: text('password'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt,
  },
  (table) => [
    uniqueIndex('accounts_provider_account_key').on(table.providerId, table.accountId),
    index('accounts_user_idx').on(table.userId),
  ],
);

/**
 * Short-lived one-time values: the phone OTP, e-mail verification, a password
 * reset. Rows expire and are swept; nothing here is durable.
 */
export const verifications = pgTable(
  'verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt,
  },
  (table) => [index('verifications_identifier_idx').on(table.identifier)],
);

export const verificationKind = pgEnum('verification_kind', ['phone_otp', 'id_document', 'bvn']);
export const verificationStatus = pgEnum('verification_status', [
  'pending',
  'approved',
  'rejected',
  'expired',
]);

/**
 * The audit trail behind a bidder's tier: one row per attempt, approved or not.
 *
 * `users.verification_tier` is the fast answer the bid path reads; this table
 * is why it says what it says. They are written in the same transaction.
 *
 * `payload_encrypted` holds an ID document reference or a BVN, encrypted with
 * AES-256-GCM before it ever reaches Postgres (`@ojalive/auth`'s `encryption`).
 * The NDPA 2023 governs this data, and a staff member reviewing a queue has no
 * business reading a raw BVN out of a database client.
 */
export const userVerifications = pgTable(
  'user_verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    kind: verificationKind('kind').notNull(),
    status: verificationStatus('status').notNull().default('pending'),
    /** The provider's own reference, for a check we did not perform ourselves. */
    providerRef: text('provider_ref'),
    payloadEncrypted: text('payload_encrypted'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'restrict' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt,
  },
  (table) => [index('user_verifications_user_idx').on(table.userId, table.kind)],
);

export const saleKind = pgEnum('sale_kind', ['timed', 'live', 'sealed']);
export const saleStatus = pgEnum('sale_status', [
  'draft',
  'scheduled',
  'open',
  'closed',
  'cancelled',
]);

export const sales = pgTable(
  'sales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull(),
    title: text('title').notNull(),
    kind: saleKind('kind').notNull().default('timed'),
    opensAt: timestamp('opens_at', { withTimezone: true }).notNull(),
    firstLotClosesAt: timestamp('first_lot_closes_at', { withTimezone: true }).notNull(),
    /** Lots close one at a time, so an extension on lot 14 cannot shove lot 15. */
    staggerSeconds: integer('stagger_seconds').notNull().default(60),
    status: saleStatus('status').notNull().default('draft'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt,
  },
  (table) => [uniqueIndex('sales_slug_key').on(table.slug)],
);

// --- the category engine (design doc §6.2 and §9) ---------------------------

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    parentId: uuid('parent_id'),
    slug: text('slug').notNull(),
    /** Materialised path, so a subtree is one indexed prefix query. */
    path: text('path').notNull(),
    name: text('name').notNull(),
    icon: text('icon'),
    seoTitle: text('seo_title'),
    seoDescription: text('seo_description'),
    sort: integer('sort').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt,
  },
  (table) => [
    uniqueIndex('categories_slug_key').on(table.slug),
    index('categories_path_idx').on(table.path),
    index('categories_parent_idx').on(table.parentId),
  ],
);

export const schemaVersionStatus = pgEnum('schema_version_status', [
  'draft',
  'published',
  'retired',
]);

/**
 * A category's attribute schema, versioned.
 *
 * A published version is **immutable**. Changing a category's fields publishes
 * a new one; every lot keeps the `schema_version_id` it was created under and
 * goes on validating and rendering against that (design doc §9.3). This is
 * expand-then-contract applied to schemas that users define, rather than to
 * database columns.
 */
export const categorySchemaVersions = pgTable(
  'category_schema_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    status: schemaVersionStatus('status').notNull().default('draft'),
    /** Validated by `parseSchemaDocument` before it is ever published. */
    fields: jsonb('fields').notNull().$type<CategorySchemaDocument>(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: uuid('published_by').references(() => users.id, { onDelete: 'restrict' }),
    createdAt,
  },
  (table) => [
    uniqueIndex('category_schema_versions_key').on(table.categoryId, table.version),
    index('category_schema_versions_status_idx').on(table.categoryId, table.status),
  ],
);

/**
 * The commercial and auction rules for a category (design doc §9.4).
 *
 * These are never read live by a running auction. They are copied onto a lot
 * when it is scheduled, because an auction's terms must not move under the
 * bidders — see `lots.rules_snapshot`.
 */
export const categoryRules = pgTable(
  'category_rules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    version: integer('version').notNull(),
    rules: jsonb('rules').notNull().$type<CategoryRulesDocument>(),
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull().defaultNow(),
    createdAt,
  },
  (table) => [
    uniqueIndex('category_rules_key').on(table.categoryId, table.version),
    index('category_rules_effective_idx').on(table.categoryId, table.effectiveFrom),
  ],
);

export const lotStatus = pgEnum('lot_status', [
  'draft',
  'submitted',
  'approved',
  'scheduled',
  'open',
  'paused',
  'closing',
  'closed',
  'cancelled',
]);

export const lotType = pgEnum('lot_type', ['single', 'bulk', 'mixed']);

export const lots = pgTable(
  'lots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'restrict' }),
    sellerId: uuid('seller_id').references(() => users.id, { onDelete: 'restrict' }),
    /**
     * Nullable on purpose: this is the expand half of expand-then-contract.
     * Lots created before the category engine existed have no category, and a
     * NOT NULL column would have required inventing one for them.
     */
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'restrict' }),
    /** The schema version this lot's attributes were validated against. */
    schemaVersionId: uuid('schema_version_id').references(() => categorySchemaVersions.id, {
      onDelete: 'restrict',
    }),
    lotNumber: integer('lot_number').notNull(),
    title: text('title').notNull(),
    slug: text('slug').notNull(),
    description: text('description').notNull().default(''),
    lotType: lotType('lot_type').notNull().default('single'),
    quantity: integer('quantity').notNull().default(1),
    /** Validated against the category's published schema version (milestone 6). */
    attributes: jsonb('attributes').notNull().default({}),
    conditionGrade: text('condition_grade'),
    startingPriceKobo: bigint('starting_price_kobo', { mode: 'bigint' }).notNull(),
    /** Null means no reserve: the lot sells for whatever the top bid is. */
    reservePriceKobo: bigint('reserve_price_kobo', { mode: 'bigint' }),
    buyNowPriceKobo: bigint('buy_now_price_kobo', { mode: 'bigint' }),
    opensAt: timestamp('opens_at', { withTimezone: true }).notNull(),
    /**
     * The authoritative end time. The soft close moves it; the closing job
     * re-reads it rather than trusting its own schedule (design doc §8.5).
     */
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    originalEndsAt: timestamp('original_ends_at', { withTimezone: true }).notNull(),
    extensionCount: integer('extension_count').notNull().default(0),
    status: lotStatus('status').notNull().default('draft'),
    /**
     * Increments, deposit percentage, premium, VAT and the anti-sniping window,
     * frozen onto the lot when it is scheduled. An auction's terms must not move
     * under the bidders, so the lot carries its own copy — never a live lookup.
     */
    rulesSnapshot: jsonb('rules_snapshot').notNull().$type<StoredLotRules>(),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt,
  },
  (table) => [
    uniqueIndex('lots_sale_lot_number_key').on(table.saleId, table.lotNumber),
    uniqueIndex('lots_slug_key').on(table.slug),
    index('lots_category_idx').on(table.categoryId, table.status),
    // Attribute containment and facet queries come straight from the category
    // schema, so the JSONB column is indexed for them (design doc §6.7).
    index('lots_attributes_idx').using('gin', table.attributes),
    // The hot query: which open lots are due to close. Partial, because the
    // answer only ever concerns open lots.
    index('lots_open_ends_at_idx')
      .on(table.endsAt)
      .where(sql`${table.status} = 'open'`),
  ],
);

export const bidEventKind = pgEnum('bid_event_kind', [
  'bid',
  'proxy_raise',
  'retraction',
  'buy_now',
  'close',
  'pause',
  'resume',
  'extend',
]);

export const bidSource = pgEnum('bid_source', ['web', 'api', 'bot', 'staff']);

/**
 * The append-only truth. Nothing here is ever UPDATEd except to mark a
 * retraction — and the retraction is itself appended as a row.
 *
 * `UNIQUE (lot_id, seq)` is what makes "exactly once, in order" a database fact
 * rather than a hope: two events can never share a sequence number, however
 * many API instances are running.
 *
 * `UNIQUE (lot_id, user_id, idempotency_key)` is the backstop for idempotency.
 * Postgres treats NULLs as distinct, so the engine's own events (close, pause)
 * carry no key and no user and are unaffected.
 */
export const bidEvents = pgTable(
  'bid_events',
  {
    id: bigserial('id', { mode: 'bigint' }).primaryKey(),
    lotId: uuid('lot_id')
      .notNull()
      .references(() => lots.id, { onDelete: 'restrict' }),
    seq: integer('seq').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'restrict' }),
    kind: bidEventKind('kind').notNull(),
    /** The bidder's secret maximum. Masked in every log, API response and view. */
    maxAmountKobo: bigint('max_amount_kobo', { mode: 'bigint' }),
    priceAfterKobo: bigint('price_after_kobo', { mode: 'bigint' }).notNull(),
    leaderAfterUserId: uuid('leader_after_user_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    idempotencyKey: text('idempotency_key'),
    /** The server clock at acceptance. The only clock that decides anything. */
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull(),
    source: bidSource('source').notNull().default('web'),
    ip: text('ip'),
    deviceId: text('device_id'),
    retractedBy: uuid('retracted_by').references(() => users.id, { onDelete: 'restrict' }),
    retractedReason: text('retracted_reason'),
    retractedAt: timestamp('retracted_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('bid_events_lot_seq_key').on(table.lotId, table.seq),
    uniqueIndex('bid_events_idempotency_key').on(table.lotId, table.userId, table.idempotencyKey),
    index('bid_events_lot_id_idx').on(table.lotId, table.id),
  ],
);

/**
 * A PROJECTION, not truth. It can be deleted entirely and rebuilt by replaying
 * `bid_events` through `packages/bid-engine`, which is exactly what the Redis
 * recovery path does (design doc §8.2) and what the rebuild test asserts.
 */
export const lotState = pgTable('lot_state', {
  lotId: uuid('lot_id')
    .primaryKey()
    .references(() => lots.id, { onDelete: 'cascade' }),
  seq: integer('seq').notNull().default(0),
  priceKobo: bigint('price_kobo', { mode: 'bigint' }).notNull(),
  leaderUserId: uuid('leader_user_id').references(() => users.id, { onDelete: 'restrict' }),
  leaderMaxKobo: bigint('leader_max_kobo', { mode: 'bigint' }),
  leaderMaxSetSeq: integer('leader_max_set_seq'),
  bidCount: integer('bid_count').notNull().default(0),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  reserveMet: boolean('reserve_met').notNull().default(false),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const closureOutcome = pgEnum('closure_outcome', [
  'sold',
  'unsold_reserve',
  'no_bids',
  'cancelled',
]);

/**
 * The last line of defence for closing exactly once. `lot_id` is the primary
 * key, so even if the delayed job, the end-time re-read and the Lua
 * compare-and-set all failed at once, the second INSERT cannot succeed.
 */
export const lotClosures = pgTable('lot_closures', {
  lotId: uuid('lot_id')
    .primaryKey()
    .references(() => lots.id, { onDelete: 'restrict' }),
  closedAt: timestamp('closed_at', { withTimezone: true }).notNull(),
  winningBidEventId: bigint('winning_bid_event_id', { mode: 'bigint' }).references(
    () => bidEvents.id,
    { onDelete: 'restrict' },
  ),
  hammerPriceKobo: bigint('hammer_price_kobo', { mode: 'bigint' }).notNull(),
  outcome: closureOutcome('outcome').notNull(),
});

export type CategoryRow = typeof categories.$inferSelect;
export type CategorySchemaVersionRow = typeof categorySchemaVersions.$inferSelect;
export type CategoryRulesRow = typeof categoryRules.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type AccountRow = typeof accounts.$inferSelect;
export type UserVerificationRow = typeof userVerifications.$inferSelect;
export type SaleRow = typeof sales.$inferSelect;
export type LotRow = typeof lots.$inferSelect;
export type BidEventRow = typeof bidEvents.$inferSelect;
export type NewBidEventRow = typeof bidEvents.$inferInsert;
export type LotStateRow = typeof lotState.$inferSelect;
export type LotClosureRow = typeof lotClosures.$inferSelect;
