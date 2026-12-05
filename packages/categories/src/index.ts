/**
 * @ojalive/categories — the category engine.
 *
 * A category's attribute schema and its auction rules are data, written by
 * staff in the admin console. From one schema document this package generates
 * the validator, the seller's form, the lot page's spec table and the category
 * page's filters — with no per-category code anywhere. That is the whole claim:
 * "Industrial Sewing Machines" can be added on a Tuesday without a developer.
 *
 * Everything here is pure. No database, no HTTP, no Redis.
 */

export * from './schema-document.js';
export * from './compile.js';
export * from './rules.js';
export * from './views.js';
export * from './filters.js';
