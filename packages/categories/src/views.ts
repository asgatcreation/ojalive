/**
 * The three other things generated from one schema document (design doc §9.2):
 * the seller's form, the lot page's spec table and the card summary.
 *
 * All pure. The web app in milestone 7 renders these models; it does not know
 * what a VIN is, and it must not need to.
 */

import type { CategoryField, CategorySchemaDocument } from './schema-document.js';

export interface FormFieldModel {
  readonly key: string;
  readonly label: string;
  readonly type: CategoryField['type'];
  readonly required: boolean;
  readonly help: string | null;
  readonly unit: string | null;
  readonly options: readonly string[];
  readonly sensitive: boolean;
  /** Bounds for the input element, so the browser can help before we do. */
  readonly min: number | null;
  readonly max: number | null;
  readonly maxLength: number | null;
  readonly pattern: string | null;
}

export interface FormGroupModel {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly FormFieldModel[];
}

function fieldModel(field: CategoryField): FormFieldModel {
  const base = {
    key: field.key,
    label: field.label,
    type: field.type,
    required: field.required,
    help: field.help ?? null,
    sensitive: field.sensitive,
    unit: null,
    options: [] as readonly string[],
    min: null,
    max: null,
    maxLength: null,
    pattern: null,
  } satisfies FormFieldModel;

  switch (field.type) {
    case 'text':
      return {
        ...base,
        maxLength: field.validation.maxLength,
        pattern: field.validation.pattern ?? null,
      };
    case 'longtext':
      return { ...base, maxLength: field.validation.maxLength };
    case 'number':
      return {
        ...base,
        unit: field.unit ?? null,
        min: field.validation.min ?? null,
        max: field.validation.max ?? null,
      };
    case 'select':
    case 'multiselect':
      return { ...base, options: field.options };
    case 'boolean':
    case 'date':
      return base;
  }
}

/**
 * The submission form: groups in the order they were declared, each with its
 * fields in the order they were declared. Required fields are not hoisted — the
 * person who wrote the schema chose that order, and a VIN belongs next to the
 * year, not next to every other mandatory field on the page.
 */
export function formModel(document: CategorySchemaDocument): FormGroupModel[] {
  return document.groups.map((group) => ({
    key: group.key,
    label: group.label,
    fields: document.fields.filter((field) => field.group === group.key).map(fieldModel),
  }));
}

export interface SpecRow {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly unit: string | null;
}

export interface SpecGroup {
  readonly key: string;
  readonly label: string;
  readonly rows: readonly SpecRow[];
}

/** All but the last four characters, for an IMEI or a chassis number. */
function mask(value: string): string {
  if (value.length <= 4) return '•'.repeat(value.length);
  return `${'•'.repeat(Math.min(8, value.length - 4))}${value.slice(-4)}`;
}

function display(field: CategoryField, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (field.type === 'boolean') return value === true ? 'Yes' : 'No';
  if (field.type === 'multiselect' && Array.isArray(value)) {
    const chosen = value.filter((item): item is string => typeof item === 'string');
    return chosen.length === 0 ? null : chosen.join(', ');
  }
  if (typeof value === 'number') {
    const grouped = field.type === 'number' ? field.grouped : true;
    return grouped ? value.toLocaleString('en-NG') : String(value);
  }
  if (typeof value !== 'string') return null;
  if (value === '') return null;
  // A sensitive value is masked here, where everything that shows a lot passes
  // through, rather than in each place that might show one.
  return field.sensitive ? mask(value) : value;
}

/** The lot page's specification table, grouped as the schema declared. */
export function specTable(
  document: CategorySchemaDocument,
  attributes: Record<string, unknown>,
): SpecGroup[] {
  const groups: SpecGroup[] = [];
  for (const group of document.groups) {
    const rows: SpecRow[] = [];
    for (const field of document.fields) {
      if (field.group !== group.key) continue;
      const value = display(field, attributes[field.key]);
      if (value === null) continue;
      rows.push({
        key: field.key,
        label: field.label,
        value,
        unit: field.type === 'number' ? (field.unit ?? null) : null,
      });
    }
    // An empty group is a heading with nothing under it, so it is left out.
    if (rows.length > 0) groups.push({ key: group.key, label: group.label, rows });
  }
  return groups;
}

/**
 * The one-line summary under a lot's title in a list — the fields the schema
 * marked `showOnCard`, in declaration order.
 */
export function cardSummary(
  document: CategorySchemaDocument,
  attributes: Record<string, unknown>,
  limit = 4,
): string[] {
  const parts: string[] = [];
  for (const field of document.fields) {
    if (!field.showOnCard) continue;
    const value = display(field, attributes[field.key]);
    if (value === null) continue;
    const unit = field.type === 'number' && field.unit !== undefined ? ` ${field.unit}` : '';
    parts.push(`${value}${unit}`);
    if (parts.length >= limit) break;
  }
  return parts;
}
