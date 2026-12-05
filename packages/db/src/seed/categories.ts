/**
 * Seeding the launch categories.
 *
 * Idempotent: a category that already exists is left alone, and its schema and
 * rules are only published if it has none. So this can run on every deploy
 * without creating a seventh copy of Vehicles or quietly retiring a schema
 * version that live lots point at.
 */

import {
  createCategory,
  getCategoryBySlug,
  publishSchemaVersion,
  publishedSchemaVersion,
  saveCategoryRules,
  currentCategoryRules,
} from '../categories.js';
import type { Database } from '../client.js';
import { LAUNCH_CATEGORIES, type LaunchCategory } from './launch-categories.js';

export interface SeedReport {
  readonly categoriesCreated: number;
  readonly categoriesExisting: number;
  readonly schemasPublished: number;
  readonly rulesSaved: number;
}

async function seedOne(
  db: Database,
  category: LaunchCategory,
  report: { created: number; existing: number; schemas: number; rules: number },
  parentId: string | null = null,
): Promise<void> {
  let row = await getCategoryBySlug(db, category.slug);
  if (row === null) {
    row = await createCategory(db, {
      slug: category.slug,
      name: category.name,
      parentId,
      icon: category.icon,
      seoTitle: category.seoTitle,
      seoDescription: category.seoDescription,
      sort: category.sort,
    });
    report.created += 1;
  } else {
    report.existing += 1;
  }

  // Only publish if there is nothing published: re-publishing would retire a
  // version that existing lots are validating and rendering against.
  if ((await publishedSchemaVersion(db, row.id)) === null) {
    await publishSchemaVersion(db, { categoryId: row.id, document: category.schema });
    report.schemas += 1;
  }

  if ((await currentCategoryRules(db, row.id)) === null) {
    await saveCategoryRules(db, { categoryId: row.id, rules: category.rules });
    report.rules += 1;
  }

  for (const child of category.children ?? []) {
    await seedOne(db, child, report, row.id);
  }
}

export async function seedLaunchCategories(db: Database): Promise<SeedReport> {
  const report = { created: 0, existing: 0, schemas: 0, rules: 0 };
  for (const category of LAUNCH_CATEGORIES) {
    await seedOne(db, category, report);
  }
  return {
    categoriesCreated: report.created,
    categoriesExisting: report.existing,
    schemasPublished: report.schemas,
    rulesSaved: report.rules,
  };
}
