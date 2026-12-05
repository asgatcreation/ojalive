import { describe, expect, it } from 'vitest';
import {
  compileAttributeValidator,
  filterModel,
  formModel,
  parseCategoryRules,
  parseSchemaDocument,
  toCommercialTerms,
  toLotRules,
} from '@ojalive/categories';
import { LAUNCH_CATEGORIES } from './launch-categories.js';

/**
 * The launch schemas are data, typed as `unknown` on purpose, so nothing in the
 * code asserts that they are valid. This is where that is proved — and it is
 * the same `parseSchemaDocument` the admin console will call, so a schema
 * written here and a schema typed on a Tuesday go through one path.
 */
describe('the launch categories', () => {
  it('ships the seven we seed', () => {
    expect(LAUNCH_CATEGORIES.map((category) => category.slug)).toEqual([
      'vehicles',
      'phones-and-tablets',
      'computers-and-laptops',
      'generators-power-and-machinery',
      'jewellery-and-watches',
      'art-and-collectibles',
      'corporate-and-government-disposals',
    ]);
  });

  it('has a unique slug per category', () => {
    const slugs = LAUNCH_CATEGORIES.map((category) => category.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it.each(LAUNCH_CATEGORIES.map((category) => [category.slug, category] as const))(
    '%s has a schema that parses and generates every view',
    (_slug, category) => {
      const document = parseSchemaDocument(category.schema);
      expect(document.fields.length).toBeGreaterThan(0);

      // Everything downstream is generated from the document, so if these three
      // work for a category, the web app needs no code for it.
      const groups = formModel(document);
      expect(groups.flatMap((group) => group.fields)).toHaveLength(document.fields.length);
      expect(filterModel(document).length).toBeGreaterThan(0);
      expect(compileAttributeValidator(document).safeParse({}).success).toBe(
        document.fields.every((field) => !field.required),
      );
    },
  );

  it.each(LAUNCH_CATEGORIES.map((category) => [category.slug, category] as const))(
    '%s has rules the engine can run',
    (_slug, category) => {
      const rules = parseCategoryRules(category.rules);
      const lotRules = toLotRules(rules);
      expect(lotRules.incrementBands.at(-1)?.upToKobo).toBeNull();
      expect(lotRules.softClose.extensionMillis).toBeGreaterThan(0);
      const terms = toCommercialTerms(rules);
      expect(terms.depositBasisPoints).toBeGreaterThan(0);
      expect(terms.vatBasisPoints).toBe(750);
    },
  );

  it('marks the identifiers that must never be shown whole', () => {
    const sensitive = LAUNCH_CATEGORIES.flatMap((category) =>
      parseSchemaDocument(category.schema)
        .fields.filter((field) => field.sensitive)
        .map((field) => `${category.slug}.${field.key}`),
    );
    expect(sensitive).toContain('vehicles.vin');
    expect(sensitive).toContain('phones-and-tablets.imei');
  });

  it('gives every category a search title and description', () => {
    for (const category of LAUNCH_CATEGORIES) {
      expect(category.seoTitle.length).toBeGreaterThan(10);
      expect(category.seoDescription.length).toBeGreaterThan(30);
    }
  });
});
