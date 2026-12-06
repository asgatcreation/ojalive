/**
 * Fixtures for the category-engine tests.
 *
 * `sampleSchema` is deliberately written as a plain object with no type
 * annotation, exactly as it would arrive from the admin console, and parsed by
 * the tests that use it. If the meta-schema stops accepting a shape staff can
 * reasonably type, these tests notice.
 */

import { parseCategoryRules, type CategoryRulesDocument } from './rules.js';
import { parseSchemaDocument, type CategorySchemaDocument } from './schema-document.js';

export const sampleSchema = {
  groups: [
    { key: 'identity', label: 'Identity' },
    { key: 'condition', label: 'Condition and history' },
    { key: 'extras', label: 'Extras' },
  ],
  fields: [
    {
      key: 'make',
      label: 'Make',
      group: 'identity',
      type: 'select',
      required: true,
      showOnCard: true,
      filterable: true,
      options: ['Toyota', 'Honda', 'Ford'],
    },
    {
      key: 'model',
      label: 'Model',
      group: 'identity',
      type: 'text',
      required: true,
      showOnCard: true,
      validation: { maxLength: 40 },
    },
    {
      key: 'vin',
      label: 'Chassis number',
      group: 'identity',
      type: 'text',
      sensitive: true,
      help: 'Seventeen characters, from the door frame',
      validation: { pattern: '^[A-HJ-NPR-Z0-9]{17}$', maxLength: 17 },
    },
    {
      key: 'mileage',
      label: 'Mileage',
      group: 'condition',
      type: 'number',
      unit: 'km',
      filterable: true,
      showOnCard: true,
      validation: { min: 0, max: 1_000_000, integer: true },
    },
    {
      key: 'year',
      label: 'Year',
      group: 'condition',
      type: 'number',
      grouped: false,
      validation: { min: 1980, max: 2030, integer: true },
    },
    {
      key: 'customs_papers',
      label: 'Customs papers',
      group: 'condition',
      type: 'boolean',
      filterable: true,
    },
    {
      key: 'first_registered',
      label: 'First registered',
      group: 'condition',
      type: 'date',
      filterable: true,
      validation: { min: '1990-01-01', max: '2030-12-31' },
    },
    {
      key: 'features',
      label: 'Features',
      group: 'extras',
      type: 'multiselect',
      filterable: true,
      options: ['Leather seats', 'Sunroof', 'Reverse camera'],
      validation: { minChosen: 0, maxChosen: 2 },
    },
    {
      key: 'notes',
      label: 'Seller notes',
      group: 'extras',
      type: 'longtext',
      validation: { maxLength: 500 },
    },
  ],
};

export function sampleDocument(): CategorySchemaDocument {
  return parseSchemaDocument(sampleSchema);
}

/** A complete set of attributes that `sampleSchema` accepts. */
export const sampleAttributes = {
  make: 'Toyota',
  model: 'Corolla',
  vin: 'JTDBR32E030123456',
  mileage: 128_400,
  year: 2016,
  customs_papers: true,
  first_registered: '2014-03-01',
  features: ['Leather seats', 'Sunroof'],
  notes: 'One owner, service history available.',
};

export const sampleRules = {
  increment_bands_kobo: [
    { upTo: 10_000_000, step: 100_000 },
    { upTo: null, step: 1_000_000 },
  ],
  deposit_percent: 10,
  buyers_premium_percent: 7.5,
  seller_commission_percent: 10,
  vat_percent: 7.5,
  soft_close: {
    window_seconds: 120,
    extension_seconds: 120,
    max_total_extension_seconds: 1_800,
  },
  inspection_required: false,
  required_documents: [],
  delivery_options: ['pickup_lagos'],
};

export function sampleRulesDocument(): CategoryRulesDocument {
  return parseCategoryRules(sampleRules);
}

/**
 * A minimal document, for the cases that are about one rule and should not drag
 * eight fields along with them.
 */
export function minimalSchema(field: Record<string, unknown>): Record<string, unknown> {
  return {
    groups: [{ key: 'main', label: 'Main' }],
    fields: [{ key: 'thing', label: 'Thing', group: 'main', type: 'text', ...field }],
  };
}
