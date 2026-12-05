/**
 * The claim this milestone exists to prove, against a real database:
 *
 * **A category nobody wrote code for can be added, and everything works.**
 *
 * "Industrial Sewing Machines" is not mentioned anywhere in this codebase
 * except in this file. Its schema is typed here exactly as staff would type it
 * into the admin console, and from that one document come the validator, the
 * seller's form, the lot page's spec table, the card summary and the category
 * page's filters — including the SQL those filters turn into.
 */

import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import {
  cardSummary,
  filterModel,
  formModel,
  parseFilters,
  specTable,
  toLotRules,
} from '@ojalive/categories';
import { createDb, type Database, type DbHandle } from './client.js';
import {
  createCategory,
  currentCategoryRules,
  freezeRulesOntoLot,
  getCategoryBySlug,
  publishSchemaVersion,
  publishedSchemaVersion,
  saveCategoryRules,
  searchLots,
  validateAttributesForCategory,
  validateAttributesForLot,
} from './categories.js';
import { toStoredRules } from './rules.js';
import { categories, categoryRules, categorySchemaVersions, lots, sales } from './schema.js';

const TEST_DATABASE_URL =
  process.env['TEST_DATABASE_URL'] ??
  process.env['DATABASE_URL'] ??
  'postgresql://ojalive:ojalive@localhost:55436/ojalive';

const suffix = randomUUID().slice(0, 8);
const slug = `industrial-sewing-machines-${suffix}`;

/** Exactly what a staff member would type in the admin console. Nothing else. */
const sewingMachineSchema = {
  groups: [
    { key: 'machine', label: 'Machine' },
    { key: 'condition', label: 'Condition' },
  ],
  fields: [
    {
      key: 'brand',
      label: 'Brand',
      group: 'machine',
      type: 'select',
      required: true,
      showOnCard: true,
      filterable: true,
      options: ['Juki', 'Brother', 'Singer'],
    },
    {
      key: 'model',
      label: 'Model',
      group: 'machine',
      type: 'text',
      required: true,
      showOnCard: true,
      validation: { maxLength: 40 },
    },
    {
      key: 'stitch_type',
      label: 'Stitch type',
      group: 'machine',
      type: 'select',
      filterable: true,
      options: ['Lockstitch', 'Overlock', 'Chainstitch'],
    },
    {
      key: 'motor_power',
      label: 'Motor power',
      group: 'machine',
      type: 'number',
      unit: 'kW',
      filterable: true,
      showOnCard: true,
      validation: { min: 0, max: 50 },
    },
    {
      key: 'serial_number',
      label: 'Serial number',
      group: 'machine',
      type: 'text',
      sensitive: true,
      validation: { pattern: '^[A-Z0-9-]{5,20}$', maxLength: 20 },
    },
    {
      key: 'three_phase',
      label: 'Needs three-phase power',
      group: 'condition',
      type: 'boolean',
      filterable: true,
    },
    {
      key: 'accessories',
      label: 'Accessories included',
      group: 'condition',
      type: 'multiselect',
      filterable: true,
      options: ['Table', 'Stand', 'Spare feet'],
    },
    {
      key: 'last_serviced',
      label: 'Last serviced',
      group: 'condition',
      type: 'date',
      filterable: true,
      validation: { min: '2000-01-01' },
    },
  ],
};

const sewingMachineRules = {
  increment_bands_kobo: [
    { upTo: 50_000_00, step: 1_000_00 },
    { upTo: null, step: 10_000_00 },
  ],
  deposit_percent: 20,
  buyers_premium_percent: 5,
  seller_commission_percent: 12.5,
  vat_percent: 7.5,
  soft_close: { window_seconds: 60, extension_seconds: 60, max_total_extension_seconds: 600 },
  inspection_required: true,
  required_documents: ['inspection'],
  delivery_options: ['pickup_lagos'],
};

const juki = {
  brand: 'Juki',
  model: 'DDL-8700',
  stitch_type: 'Lockstitch',
  motor_power: 0.55,
  serial_number: 'JK-88112233',
  three_phase: false,
  accessories: ['Table', 'Stand'],
  last_serviced: '2025-04-18',
};

const brother = {
  brand: 'Brother',
  model: 'B-845',
  stitch_type: 'Overlock',
  motor_power: 2.2,
  three_phase: true,
  accessories: ['Stand'],
  last_serviced: '2023-11-02',
};

let handle: DbHandle;
let db: Database;
let categoryId: string;
let saleId: string;
const lotIds: string[] = [];

async function makeLot(input: {
  readonly title: string;
  readonly attributes: Record<string, unknown>;
  readonly schemaVersionId: string | null;
  readonly status?: 'draft' | 'scheduled' | 'open';
}): Promise<string> {
  const endsAt = new Date(Date.now() + 3_600_000);
  const [row] = await db
    .insert(lots)
    .values({
      saleId,
      categoryId,
      schemaVersionId: input.schemaVersionId,
      lotNumber: lotIds.length + 1,
      title: input.title,
      slug: `lot-${suffix}-${String(lotIds.length + 1)}`,
      attributes: input.attributes,
      startingPriceKobo: 50_000_00n,
      opensAt: new Date(Date.now() - 3_600_000),
      endsAt,
      originalEndsAt: endsAt,
      status: input.status ?? 'draft',
      // Deliberately a placeholder: the point of several tests below is that
      // `freezeRulesOntoLot` replaces it with the category's own rules.
      rulesSnapshot: toStoredRules({
        incrementBands: [{ upToKobo: null, stepKobo: 100_00n }],
        softClose: { windowMillis: 0, extensionMillis: 0, maxTotalExtensionMillis: 0 },
      }),
      isDemo: true,
    })
    .returning({ id: lots.id });
  if (row === undefined) throw new Error('Could not insert the test lot');
  lotIds.push(row.id);
  return row.id;
}

beforeAll(async () => {
  handle = createDb({ url: TEST_DATABASE_URL, max: 5 });
  db = handle.db;

  const [sale] = await db
    .insert(sales)
    .values({
      slug: `sewing-sale-${suffix}`,
      title: `Sewing sale ${suffix}`,
      opensAt: new Date(Date.now() - 86_400_000),
      firstLotClosesAt: new Date(Date.now() + 3_600_000),
      status: 'open',
      isDemo: true,
    })
    .returning({ id: sales.id });
  if (sale === undefined) throw new Error('Could not seed the sale');
  saleId = sale.id;
});

afterAll(async () => {
  if (lotIds.length > 0) await db.delete(lots).where(inArray(lots.id, lotIds));
  if (saleId !== undefined) await db.delete(sales).where(eq(sales.id, saleId));
  if (categoryId !== undefined) {
    await db.delete(categoryRules).where(eq(categoryRules.categoryId, categoryId));
    await db
      .delete(categorySchemaVersions)
      .where(eq(categorySchemaVersions.categoryId, categoryId));
    await db.delete(categories).where(eq(categories.id, categoryId));
  }
  await handle.close();
});

describe('adding a category with no code change', () => {
  it('creates the category, publishes its schema and saves its rules', async () => {
    const category = await createCategory(db, {
      slug,
      name: 'Industrial Sewing Machines',
      icon: 'tool',
      seoTitle: 'Industrial sewing machine auctions in Nigeria',
      seoDescription: 'Bid on Juki, Brother and Singer industrial machines.',
      sort: 90,
    });
    categoryId = category.id;
    expect(category.path).toBe(`/${slug}`);

    const version = await publishSchemaVersion(db, {
      categoryId,
      document: sewingMachineSchema,
    });
    expect(version.version).toBe(1);
    expect(version.status).toBe('published');

    const saved = await saveCategoryRules(db, { categoryId, rules: sewingMachineRules });
    expect(saved.version).toBe(1);

    // Read back the way the site will read it: by slug, with no prior knowledge.
    const found = await getCategoryBySlug(db, slug);
    expect(found?.id).toBe(categoryId);
  });

  it('refuses a schema document that cannot be published', async () => {
    await expect(
      publishSchemaVersion(db, {
        categoryId,
        document: {
          groups: [],
          fields: [{ key: 'x', label: 'X', group: 'nope', type: 'boolean' }],
        },
      }),
    ).rejects.toThrow();
    // The failed attempt left nothing behind.
    const current = await publishedSchemaVersion(db, categoryId);
    expect(current?.version).toBe(1);
  });

  it('validates a lot against the schema it just published', async () => {
    const good = await validateAttributesForCategory(db, { categoryId, attributes: juki });
    expect(good.ok).toBe(true);

    const missingModel = await validateAttributesForCategory(db, {
      categoryId,
      attributes: { brand: 'Juki' },
    });
    expect(missingModel.ok).toBe(false);

    const undeclaredKey = await validateAttributesForCategory(db, {
      categoryId,
      attributes: { ...juki, colour: 'grey' },
    });
    expect(undeclaredKey.ok).toBe(false);

    const badChoice = await validateAttributesForCategory(db, {
      categoryId,
      attributes: { ...juki, brand: 'Pfaff' },
    });
    expect(badChoice.ok).toBe(false);
  });

  it('generates the form, the spec table and the card from the stored document', async () => {
    const version = await publishedSchemaVersion(db, categoryId);
    if (version === null) throw new Error('expected a published version');
    const document = version.fields;

    expect(formModel(document).map((group) => group.label)).toEqual(['Machine', 'Condition']);
    expect(filterModel(document).map((model) => model.key)).toEqual([
      'brand',
      'stitch_type',
      'motor_power',
      'three_phase',
      'accessories',
      'last_serviced',
    ]);

    const rows = specTable(document, juki).flatMap((group) => group.rows);
    const serial = rows.find((row) => row.key === 'serial_number');
    expect(serial?.value.endsWith('2233')).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(juki.serial_number);

    expect(cardSummary(document, juki)).toEqual(['Juki', 'DDL-8700', '0.55 kW']);
  });

  it('freezes the category rules onto a lot, and refuses once it is open', async () => {
    const version = await publishedSchemaVersion(db, categoryId);
    if (version === null) throw new Error('expected a published version');

    const lotId = await makeLot({
      title: 'Juki DDL-8700 lockstitch',
      attributes: juki,
      schemaVersionId: version.id,
      status: 'draft',
    });

    expect(await freezeRulesOntoLot(db, lotId)).toEqual({ frozen: true });

    const rules = await currentCategoryRules(db, categoryId);
    if (rules === null) throw new Error('expected category rules');
    const [stored] = await db
      .select({ snapshot: lots.rulesSnapshot })
      .from(lots)
      .where(eq(lots.id, lotId));
    expect(stored?.snapshot).toEqual(toStoredRules(toLotRules(rules)));

    // Now open it: the terms must not move under people who have already bid.
    await db.update(lots).set({ status: 'open' }).where(eq(lots.id, lotId));
    const refused = await freezeRulesOntoLot(db, lotId);
    expect(refused).toEqual({ frozen: false, reason: "a open lot's rules cannot be changed" });
  });

  it('finds lots by the category’s own filters, through real SQL', async () => {
    const version = await publishedSchemaVersion(db, categoryId);
    if (version === null) throw new Error('expected a published version');
    const document = version.fields;

    await makeLot({
      title: 'Brother B-845 overlock',
      attributes: brother,
      schemaVersionId: version.id,
      status: 'open',
    });

    const run = async (query: Record<string, string>): Promise<string[]> => {
      const { filters } = parseFilters(document, query);
      const found = await searchLots(db, { categoryId, filters });
      return found.map((lot) => lot.title).sort();
    };

    expect(await run({})).toEqual(['Brother B-845 overlock', 'Juki DDL-8700 lockstitch']);
    expect(await run({ brand: 'Juki' })).toEqual(['Juki DDL-8700 lockstitch']);
    expect(await run({ brand: 'Juki,Brother' })).toEqual([
      'Brother B-845 overlock',
      'Juki DDL-8700 lockstitch',
    ]);
    expect(await run({ motor_power: '..1' })).toEqual(['Juki DDL-8700 lockstitch']);
    expect(await run({ motor_power: '1..5' })).toEqual(['Brother B-845 overlock']);
    expect(await run({ three_phase: 'true' })).toEqual(['Brother B-845 overlock']);
    expect(await run({ accessories: 'Table' })).toEqual(['Juki DDL-8700 lockstitch']);
    expect(await run({ accessories: 'Table,Stand' })).toEqual([
      'Brother B-845 overlock',
      'Juki DDL-8700 lockstitch',
    ]);
    expect(await run({ last_serviced: '2025-01-01..' })).toEqual(['Juki DDL-8700 lockstitch']);
    expect(await run({ brand: 'Juki', three_phase: 'true' })).toEqual([]);

    // A key the schema does not offer is ignored, not guessed at, so it cannot
    // reach SQL at all.
    expect(await run({ 'motor_power); drop table lots --': '1..5' })).toEqual([
      'Brother B-845 overlock',
      'Juki DDL-8700 lockstitch',
    ]);
  });

  /**
   * The `jsonb_typeof` guard: one lot with a string where a number belongs must
   * not make the whole query fail. Inserted directly, because the validator
   * would never let this through — the shape a pre-engine lot could have.
   */
  it('survives a lot whose stored value is the wrong type', async () => {
    const version = await publishedSchemaVersion(db, categoryId);
    if (version === null) throw new Error('expected a published version');
    const document = version.fields;

    await makeLot({
      title: 'Singer with a bad record',
      attributes: { brand: 'Singer', model: 'Old', motor_power: 'unknown' },
      schemaVersionId: null,
      status: 'open',
    });

    const { filters } = parseFilters(document, { motor_power: '0..50' });
    const found = await searchLots(db, { categoryId, filters });
    expect(found.map((lot) => lot.title).sort()).toEqual([
      'Brother B-845 overlock',
      'Juki DDL-8700 lockstitch',
    ]);
  });

  /**
   * Publishing version 2 retires version 1, and a lot created under version 1
   * goes on being judged by version 1 — that is the whole point of versioning
   * the schema rather than editing it.
   */
  it('publishes a second version without disturbing existing lots', async () => {
    const first = await publishedSchemaVersion(db, categoryId);
    if (first === null) throw new Error('expected a published version');

    const withWarranty = {
      ...sewingMachineSchema,
      fields: [
        ...sewingMachineSchema.fields,
        {
          key: 'warranty_months',
          label: 'Warranty',
          group: 'condition',
          type: 'number',
          unit: 'hours',
          required: true,
          validation: { min: 0, max: 36, integer: true },
        },
      ],
    };

    const second = await publishSchemaVersion(db, { categoryId, document: withWarranty });
    expect(second.version).toBe(2);
    expect((await publishedSchemaVersion(db, categoryId))?.id).toBe(second.id);

    const retired = await db
      .select({ status: categorySchemaVersions.status })
      .from(categorySchemaVersions)
      .where(eq(categorySchemaVersions.id, first.id));
    expect(retired[0]?.status).toBe('retired');

    // The new version demands a warranty; the old one does not.
    const underNew = await validateAttributesForCategory(db, { categoryId, attributes: juki });
    expect(underNew.ok).toBe(false);

    const lotId = lotIds[0];
    if (lotId === undefined) throw new Error('expected the Juki lot');
    const underOld = await validateAttributesForLot(db, {
      schemaVersionId: first.id,
      attributes: juki,
    });
    expect(underOld.ok).toBe(true);

    const [row] = await db
      .select({ schemaVersionId: lots.schemaVersionId })
      .from(lots)
      .where(eq(lots.id, lotId));
    expect(row?.schemaVersionId).toBe(first.id);
  });
});
