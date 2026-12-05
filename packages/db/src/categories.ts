/**
 * The database side of the category engine: publishing schema versions, saving
 * rules, freezing those rules onto a lot, and turning a category's own filters
 * into SQL.
 *
 * Two invariants this file exists to keep:
 *
 * - **A published schema version is never updated.** Publishing writes a new
 *   row and retires the old one, in one transaction. Lots keep pointing at the
 *   version they were created under (design doc §9.3).
 * - **Rules are copied onto a lot when it is scheduled, never read live.** An
 *   auction's terms must not move under the bidders, so a lot carries its own
 *   frozen copy and the running engine never consults the category again.
 */

import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import {
  createValidatorCache,
  parseCategoryRules,
  parseSchemaDocument,
  toLotRules,
  validateAttributes,
  type AttributeFilter,
  type AttributeResult,
  type CategoryRulesDocument,
} from '@ojalive/categories';
import type { Database } from './client.js';
import { toStoredRules } from './rules.js';
import {
  categories,
  categoryRules,
  categorySchemaVersions,
  lots,
  type CategoryRow,
  type CategoryRulesRow,
  type CategorySchemaVersionRow,
} from './schema.js';

export class CategoryError extends Error {}

/** One process-wide cache. A published version is immutable, so it never stales. */
const validators = createValidatorCache();

export interface NewCategory {
  readonly slug: string;
  readonly name: string;
  readonly parentId?: string | null;
  readonly icon?: string | null;
  readonly seoTitle?: string | null;
  readonly seoDescription?: string | null;
  readonly sort?: number;
}

/**
 * Create a category, materialising its path from its parent's.
 *
 * The path is what makes "every lot under Vehicles, including motorcycles" one
 * indexed prefix query instead of a recursive walk.
 */
export async function createCategory(db: Database, input: NewCategory): Promise<CategoryRow> {
  let path = `/${input.slug}`;
  if (input.parentId !== undefined && input.parentId !== null) {
    const parent = await getCategory(db, input.parentId);
    if (parent === null) throw new CategoryError(`No such parent category: ${input.parentId}`);
    path = `${parent.path}/${input.slug}`;
  }

  const rows = await db
    .insert(categories)
    .values({
      slug: input.slug,
      name: input.name,
      parentId: input.parentId ?? null,
      path,
      icon: input.icon ?? null,
      seoTitle: input.seoTitle ?? null,
      seoDescription: input.seoDescription ?? null,
      sort: input.sort ?? 0,
    })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new CategoryError(`Could not create category ${input.slug}`);
  return row;
}

export async function getCategory(db: Database, categoryId: string): Promise<CategoryRow | null> {
  const rows = await db.select().from(categories).where(eq(categories.id, categoryId)).limit(1);
  return rows[0] ?? null;
}

export async function getCategoryBySlug(db: Database, slug: string): Promise<CategoryRow | null> {
  const rows = await db.select().from(categories).where(eq(categories.slug, slug)).limit(1);
  return rows[0] ?? null;
}

/** A category and everything beneath it, by materialised path. */
export async function categorySubtree(db: Database, categoryId: string): Promise<CategoryRow[]> {
  const root = await getCategory(db, categoryId);
  if (root === null) return [];
  return db
    .select()
    .from(categories)
    .where(sql`${categories.path} = ${root.path} or ${categories.path} like ${`${root.path}/%`}`)
    .orderBy(asc(categories.sort), asc(categories.name));
}

export async function rootCategories(db: Database): Promise<CategoryRow[]> {
  return db
    .select()
    .from(categories)
    .where(and(isNull(categories.parentId), eq(categories.isActive, true)))
    .orderBy(asc(categories.sort), asc(categories.name));
}

/**
 * Publish a new schema version for a category.
 *
 * The document is validated first — a schema that cannot be compiled must never
 * reach the database, because every future lot in the category would depend on
 * it. Then the previous published version is retired and the new one inserted,
 * in the same transaction, so there is never a moment with two published
 * versions or none.
 */
export async function publishSchemaVersion(
  db: Database,
  input: {
    readonly categoryId: string;
    readonly document: unknown;
    readonly publishedBy?: string | null;
  },
): Promise<CategorySchemaVersionRow> {
  const document = parseSchemaDocument(input.document);

  return db.transaction(async (tx) => {
    const existing = await tx
      .select({ version: categorySchemaVersions.version })
      .from(categorySchemaVersions)
      .where(eq(categorySchemaVersions.categoryId, input.categoryId))
      .orderBy(desc(categorySchemaVersions.version))
      .limit(1);

    const nextVersion = (existing[0]?.version ?? 0) + 1;

    await tx
      .update(categorySchemaVersions)
      .set({ status: 'retired' })
      .where(
        and(
          eq(categorySchemaVersions.categoryId, input.categoryId),
          eq(categorySchemaVersions.status, 'published'),
        ),
      );

    const rows = await tx
      .insert(categorySchemaVersions)
      .values({
        categoryId: input.categoryId,
        version: nextVersion,
        status: 'published',
        fields: document,
        publishedAt: new Date(),
        publishedBy: input.publishedBy ?? null,
      })
      .returning();

    const row = rows[0];
    if (row === undefined) throw new CategoryError('Could not publish the schema version');
    return row;
  });
}

export async function publishedSchemaVersion(
  db: Database,
  categoryId: string,
): Promise<CategorySchemaVersionRow | null> {
  const rows = await db
    .select()
    .from(categorySchemaVersions)
    .where(
      and(
        eq(categorySchemaVersions.categoryId, categoryId),
        eq(categorySchemaVersions.status, 'published'),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function getSchemaVersion(
  db: Database,
  schemaVersionId: string,
): Promise<CategorySchemaVersionRow | null> {
  const rows = await db
    .select()
    .from(categorySchemaVersions)
    .where(eq(categorySchemaVersions.id, schemaVersionId))
    .limit(1);
  return rows[0] ?? null;
}

/** Save a new version of a category's rules. Validated before it is stored. */
export async function saveCategoryRules(
  db: Database,
  input: { readonly categoryId: string; readonly rules: unknown; readonly effectiveFrom?: Date },
): Promise<CategoryRulesRow> {
  const document = parseCategoryRules(input.rules);

  const existing = await db
    .select({ version: categoryRules.version })
    .from(categoryRules)
    .where(eq(categoryRules.categoryId, input.categoryId))
    .orderBy(desc(categoryRules.version))
    .limit(1);

  const rows = await db
    .insert(categoryRules)
    .values({
      categoryId: input.categoryId,
      version: (existing[0]?.version ?? 0) + 1,
      rules: document,
      effectiveFrom: input.effectiveFrom ?? new Date(),
    })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new CategoryError('Could not save the category rules');
  return row;
}

/** The rules in force for a category now. */
export async function currentCategoryRules(
  db: Database,
  categoryId: string,
): Promise<CategoryRulesDocument | null> {
  const rows = await db
    .select()
    .from(categoryRules)
    .where(
      and(eq(categoryRules.categoryId, categoryId), sql`${categoryRules.effectiveFrom} <= now()`),
    )
    .orderBy(desc(categoryRules.effectiveFrom), desc(categoryRules.version))
    .limit(1);
  return rows[0]?.rules ?? null;
}

/**
 * Freeze a category's current rules onto a lot (design doc §9.4).
 *
 * This is the one moment the two are connected. After it, the lot's own
 * `rules_snapshot` is what the engine runs on, and staff can change the
 * category's rules at three in the afternoon without changing the terms of an
 * auction that is already under way.
 *
 * Refused once a lot is open: changing the increment table or the soft close
 * mid-auction would move the rules under people who have already bid.
 */
export async function freezeRulesOntoLot(
  db: Database,
  lotId: string,
): Promise<{ readonly frozen: true } | { readonly frozen: false; readonly reason: string }> {
  const rows = await db
    .select({ id: lots.id, status: lots.status, categoryId: lots.categoryId })
    .from(lots)
    .where(eq(lots.id, lotId))
    .limit(1);

  const lot = rows[0];
  if (lot === undefined) return { frozen: false, reason: 'no such lot' };
  if (lot.categoryId === null) return { frozen: false, reason: 'the lot has no category' };
  if (!['draft', 'submitted', 'approved', 'scheduled'].includes(lot.status)) {
    return { frozen: false, reason: `a ${lot.status} lot's rules cannot be changed` };
  }

  const document = await currentCategoryRules(db, lot.categoryId);
  if (document === null) return { frozen: false, reason: 'the category has no rules yet' };

  await db
    .update(lots)
    .set({ rulesSnapshot: toStoredRules(toLotRules(document)) })
    .where(eq(lots.id, lotId));

  return { frozen: true };
}

/**
 * Validate a lot's attributes against the schema version it belongs to.
 *
 * Note which version: the lot's own, not the category's current one. A lot
 * created last month is judged by the rules it was created under.
 */
export async function validateAttributesForLot(
  db: Database,
  input: { readonly schemaVersionId: string; readonly attributes: unknown },
): Promise<AttributeResult> {
  const version = await getSchemaVersion(db, input.schemaVersionId);
  if (version === null) {
    return { ok: false, problems: [{ key: '_', message: 'unknown schema version' }] };
  }
  const validator = validators.forVersion(version.id, version.fields);
  return validateAttributes(validator, input.attributes);
}

/** The compiled validator for a category's current published schema. */
export async function validateAttributesForCategory(
  db: Database,
  input: { readonly categoryId: string; readonly attributes: unknown },
): Promise<
  | { readonly ok: false; readonly problems: readonly { key: string; message: string }[] }
  | {
      readonly ok: true;
      readonly attributes: Record<string, unknown>;
      readonly schemaVersionId: string;
    }
> {
  const version = await publishedSchemaVersion(db, input.categoryId);
  if (version === null) {
    return {
      ok: false,
      problems: [{ key: '_', message: 'this category has no published schema' }],
    };
  }
  const validator = validators.forVersion(version.id, version.fields);
  const result = validateAttributes(validator, input.attributes);
  return result.ok
    ? { ok: true, attributes: result.attributes, schemaVersionId: version.id }
    : { ok: false, problems: result.problems };
}

/**
 * One attribute filter as a SQL condition.
 *
 * Keys and values are both bound as parameters — nothing is interpolated into
 * the statement, even though the keys came from a schema that already restricts
 * them to `[a-z][a-z0-9_]*`. Two defences are better than one when the input
 * started life in an admin form.
 *
 * The containment forms (`@>`) are the ones the GIN index on `lots.attributes`
 * can serve. The numeric comparisons cannot use it, so they are guarded by
 * `jsonb_typeof` — without that, one lot with a string where a number belongs
 * would fail the whole query rather than just not match.
 */
function filterCondition(filter: AttributeFilter): SQL {
  switch (filter.kind) {
    case 'number_range': {
      const parts: SQL[] = [sql`jsonb_typeof(${lots.attributes} -> ${filter.key}) = 'number'`];
      if (filter.min !== null) {
        parts.push(sql`(${lots.attributes} ->> ${filter.key})::numeric >= ${filter.min}`);
      }
      if (filter.max !== null) {
        parts.push(sql`(${lots.attributes} ->> ${filter.key})::numeric <= ${filter.max}`);
      }
      return sql.join(parts, sql` and `);
    }
    case 'date_range': {
      const parts: SQL[] = [sql`jsonb_typeof(${lots.attributes} -> ${filter.key}) = 'string'`];
      if (filter.min !== null) {
        parts.push(sql`${lots.attributes} ->> ${filter.key} >= ${filter.min}`);
      }
      if (filter.max !== null) {
        parts.push(sql`${lots.attributes} ->> ${filter.key} <= ${filter.max}`);
      }
      return sql.join(parts, sql` and `);
    }
    case 'one_of': {
      const options = filter.values.map(
        (value) => sql`${lots.attributes} @> ${JSON.stringify({ [filter.key]: value })}::jsonb`,
      );
      return sql`(${sql.join(options, sql` or `)})`;
    }
    case 'contains_any': {
      const options = filter.values.map(
        (value) => sql`${lots.attributes} -> ${filter.key} @> ${JSON.stringify([value])}::jsonb`,
      );
      return sql`(${sql.join(options, sql` or `)})`;
    }
    case 'boolean':
      return sql`${lots.attributes} @> ${JSON.stringify({ [filter.key]: filter.value })}::jsonb`;
  }
}

export interface LotSearch {
  readonly categoryId?: string;
  /** Include lots in child categories too, by materialised path. */
  readonly includeDescendants?: boolean;
  readonly filters?: readonly AttributeFilter[];
  readonly statuses?: readonly ('open' | 'scheduled' | 'closed')[];
  readonly limit?: number;
}

/** Find lots by category and by the category's own attribute filters. */
export async function searchLots(db: Database, search: LotSearch) {
  const conditions: SQL[] = [];

  if (search.categoryId !== undefined) {
    if (search.includeDescendants === true) {
      const subtree = await categorySubtree(db, search.categoryId);
      const ids = subtree.map((category) => category.id);
      if (ids.length === 0) return [];
      conditions.push(sql`${inArray(lots.categoryId, ids)}`);
    } else {
      conditions.push(sql`${eq(lots.categoryId, search.categoryId)}`);
    }
  }

  if (search.statuses !== undefined && search.statuses.length > 0) {
    conditions.push(sql`${inArray(lots.status, [...search.statuses])}`);
  }

  for (const filter of search.filters ?? []) {
    conditions.push(filterCondition(filter));
  }

  const where = conditions.length === 0 ? undefined : sql.join(conditions, sql` and `);
  const query = db
    .select()
    .from(lots)
    .orderBy(asc(lots.endsAt))
    .limit(search.limit ?? 50);
  return where === undefined ? query : query.where(where);
}
