/**
 * `pnpm --filter @ojalive/db db:seed`
 *
 * Seeds the launch categories. It never touches users, sales, lots or bids —
 * the stability rules say a seed script must not be able to harm real data, and
 * the simplest way to honour that is for it to only ever write the two tables
 * it owns.
 */

import process from 'node:process';
import { createDb } from '../client.js';
import { seedLaunchCategories } from './categories.js';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (url === undefined || url === '') {
    throw new Error('DATABASE_URL is required to seed');
  }

  const handle = createDb({ url, max: 2 });
  try {
    const report = await seedLaunchCategories(handle.db);
    // eslint-disable-next-line no-console
    console.log(
      `Categories: ${String(report.categoriesCreated)} created, ` +
        `${String(report.categoriesExisting)} already there. ` +
        `Schemas published: ${String(report.schemasPublished)}. ` +
        `Rule sets saved: ${String(report.rulesSaved)}.`,
    );
  } finally {
    await handle.close();
  }
}

main().catch((error: unknown) => {
  console.error('Seeding failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
