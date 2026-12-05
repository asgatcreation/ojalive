/**
 * Filters, generated from the same schema document.
 *
 * Two halves, kept apart on purpose. The **model** (what filters a category
 * offers, in what style) is pure and is what the web app renders. The **parse**
 * step turns a query string into typed filter values, rejecting anything the
 * schema does not offer — so a crafted query cannot reach the database with a
 * key or an operator nobody declared.
 *
 * Translating these into JSONB predicates happens in `@ojalive/db`, because
 * that is where SQL belongs. This package never builds a query.
 */

import { z } from 'zod';
import type { CategoryField, CategorySchemaDocument } from './schema-document.js';
import type { FILTER_STYLES } from './schema-document.js';

export interface FilterModel {
  readonly key: string;
  readonly label: string;
  readonly type: CategoryField['type'];
  readonly style: (typeof FILTER_STYLES)[number];
  readonly unit: string | null;
  readonly options: readonly string[];
  readonly min: number | null;
  readonly max: number | null;
}

/** A sensible default, so a schema need not state the obvious. */
function defaultStyle(field: CategoryField): (typeof FILTER_STYLES)[number] | null {
  switch (field.type) {
    case 'number':
    case 'date':
      return 'range';
    case 'select':
    case 'multiselect':
      return 'chips';
    case 'boolean':
      return 'toggle';
    case 'text':
    case 'longtext':
      return null;
  }
}

/** The filters a category page offers, in schema order. */
export function filterModel(document: CategorySchemaDocument): FilterModel[] {
  const models: FilterModel[] = [];
  for (const field of document.fields) {
    if (!field.filterable) continue;
    const style = field.filterStyle ?? defaultStyle(field);
    // Free text is searched, not filtered: that is what the tsvector and the
    // trigram index are for, so a text field marked filterable is skipped here
    // rather than turned into an exact-match trap.
    if (style === null) continue;

    models.push({
      key: field.key,
      label: field.label,
      type: field.type,
      style,
      unit: field.type === 'number' ? (field.unit ?? null) : null,
      options: field.type === 'select' || field.type === 'multiselect' ? field.options : [],
      min: field.type === 'number' ? (field.validation.min ?? null) : null,
      max: field.type === 'number' ? (field.validation.max ?? null) : null,
    });
  }
  return models;
}

export type AttributeFilter =
  | {
      readonly kind: 'number_range';
      readonly key: string;
      readonly min: number | null;
      readonly max: number | null;
    }
  | {
      readonly kind: 'date_range';
      readonly key: string;
      readonly min: string | null;
      readonly max: string | null;
    }
  | { readonly kind: 'one_of'; readonly key: string; readonly values: readonly string[] }
  | { readonly kind: 'contains_any'; readonly key: string; readonly values: readonly string[] }
  | { readonly kind: 'boolean'; readonly key: string; readonly value: boolean };

const numberLike = z.coerce.number().finite();
const dateLike = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** `?mileage=0..120000&transmission=Automatic,Manual&customs_papers=true` */
export interface FilterQuery {
  readonly [key: string]: string | readonly string[] | undefined;
}

export interface ParsedFilters {
  readonly filters: readonly AttributeFilter[];
  /** Query keys that are not filters on this category, kept for diagnostics. */
  readonly ignored: readonly string[];
}

function asValues(raw: string | readonly string[]): string[] {
  // `Array.isArray` does not narrow a `readonly string[]`, so the check is on
  // the string side instead.
  const list: readonly string[] = typeof raw === 'string' ? raw.split(',') : raw;
  return list.map((value) => value.trim()).filter((value) => value.length > 0);
}

/**
 * Parse a query against a category's own schema.
 *
 * Anything the schema does not declare as a filter is ignored rather than
 * guessed at, and every value is coerced through the field's own type. A filter
 * for a key that does not exist, or a range on a select, never reaches SQL.
 */
export function parseFilters(document: CategorySchemaDocument, query: FilterQuery): ParsedFilters {
  const models = new Map(filterModel(document).map((model) => [model.key, model]));
  const filters: AttributeFilter[] = [];
  const ignored: string[] = [];

  for (const [key, raw] of Object.entries(query)) {
    if (raw === undefined) continue;
    const model = models.get(key);
    if (model === undefined) {
      ignored.push(key);
      continue;
    }

    const values = asValues(raw);
    if (values.length === 0) continue;

    switch (model.type) {
      case 'number': {
        const [from, to] = splitRange(values[0] ?? '');
        const min = from === null ? null : numberLike.safeParse(from);
        const max = to === null ? null : numberLike.safeParse(to);
        const lower = min !== null && min.success ? min.data : null;
        const upper = max !== null && max.success ? max.data : null;
        if (lower === null && upper === null) {
          ignored.push(key);
          break;
        }
        filters.push({ kind: 'number_range', key, min: lower, max: upper });
        break;
      }
      case 'date': {
        const [from, to] = splitRange(values[0] ?? '');
        const lower = from !== null && dateLike.safeParse(from).success ? from : null;
        const upper = to !== null && dateLike.safeParse(to).success ? to : null;
        if (lower === null && upper === null) {
          ignored.push(key);
          break;
        }
        filters.push({ kind: 'date_range', key, min: lower, max: upper });
        break;
      }
      case 'select': {
        const allowed = values.filter((value) => model.options.includes(value));
        if (allowed.length === 0) {
          ignored.push(key);
          break;
        }
        filters.push({ kind: 'one_of', key, values: allowed });
        break;
      }
      case 'multiselect': {
        const allowed = values.filter((value) => model.options.includes(value));
        if (allowed.length === 0) {
          ignored.push(key);
          break;
        }
        filters.push({ kind: 'contains_any', key, values: allowed });
        break;
      }
      case 'boolean': {
        const value = values[0];
        if (value !== 'true' && value !== 'false') {
          ignored.push(key);
          break;
        }
        filters.push({ kind: 'boolean', key, value: value === 'true' });
        break;
      }
      case 'text':
      case 'longtext':
        ignored.push(key);
        break;
    }
  }

  return { filters, ignored };
}

/**
 * `"1000..5000"`, `"1000.."`, `"..5000"`, or a lone `"5000"` meaning exactly
 * that value.
 *
 * The separator is `..` and not `-` because an ISO date is full of hyphens:
 * `2010-01-01-2020-12-31` cannot be split sensibly, and a hyphen separator also
 * collides with a negative number. Two dots cost nothing and are unambiguous.
 */
function splitRange(value: string): [string | null, string | null] {
  const at = value.indexOf('..');
  if (at === -1) {
    const only = value.trim();
    return only === '' ? [null, null] : [only, only];
  }
  const from = value.slice(0, at).trim();
  const to = value.slice(at + 2).trim();
  return [from === '' ? null : from, to === '' ? null : to];
}
