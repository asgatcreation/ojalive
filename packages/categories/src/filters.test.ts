import { describe, expect, it } from 'vitest';
import { filterModel, parseFilters, type AttributeFilter } from './filters.js';
import { parseSchemaDocument } from './schema-document.js';
import { minimalSchema, sampleDocument } from './test-support.js';

const schema = sampleDocument();

function parse(query: Record<string, string | string[] | undefined>): readonly AttributeFilter[] {
  return parseFilters(schema, query).filters;
}

describe('filterModel', () => {
  it('offers only the filterable fields, in schema order', () => {
    expect(filterModel(schema).map((model) => model.key)).toEqual([
      'make',
      'mileage',
      'customs_papers',
      'first_registered',
      'features',
    ]);
  });

  it('picks a sensible default style per type, so a schema need not state it', () => {
    const styles = new Map(filterModel(schema).map((model) => [model.key, model.style]));
    expect(styles.get('make')).toBe('chips');
    expect(styles.get('mileage')).toBe('range');
    expect(styles.get('customs_papers')).toBe('toggle');
    expect(styles.get('first_registered')).toBe('range');
    expect(styles.get('features')).toBe('chips');
  });

  it('honours an explicit style over the default', () => {
    const explicit = parseSchemaDocument({
      groups: [{ key: 'main', label: 'Main' }],
      fields: [
        {
          key: 'brand',
          label: 'Brand',
          group: 'main',
          type: 'select',
          options: ['a', 'b'],
          filterable: true,
          filterStyle: 'select',
        },
      ],
    });
    expect(filterModel(explicit)[0]?.style).toBe('select');
  });

  /**
   * Free text is searched, not filtered. A text field marked filterable is
   * skipped rather than turned into an exact-match trap that matches nothing.
   */
  it('skips free text even when it is marked filterable', () => {
    const texty = parseSchemaDocument(minimalSchema({ filterable: true }));
    expect(filterModel(texty)).toEqual([]);
  });

  it('carries the bounds and options the filter UI needs', () => {
    const models = new Map(filterModel(schema).map((model) => [model.key, model]));
    expect(models.get('mileage')).toMatchObject({ unit: 'km', min: 0, max: 1_000_000 });
    expect(models.get('make')?.options).toEqual(['Toyota', 'Honda', 'Ford']);
    expect(models.get('customs_papers')).toMatchObject({ unit: null, min: null, max: null });
  });
});

/**
 * The parse step is a security boundary as much as a convenience: a crafted
 * query must not reach the database with a key or an operator nobody declared.
 */
describe('parseFilters', () => {
  it('parses a number range', () => {
    expect(parse({ mileage: '0..120000' })).toEqual([
      { kind: 'number_range', key: 'mileage', min: 0, max: 120_000 },
    ]);
  });

  it('parses an open-ended range at either end', () => {
    expect(parse({ mileage: '50000..' })).toEqual([
      { kind: 'number_range', key: 'mileage', min: 50_000, max: null },
    ]);
    expect(parse({ mileage: '..50000' })).toEqual([
      { kind: 'number_range', key: 'mileage', min: null, max: 50_000 },
    ]);
  });

  it('reads a lone value as an exact match', () => {
    expect(parse({ mileage: '120000' })).toEqual([
      { kind: 'number_range', key: 'mileage', min: 120_000, max: 120_000 },
    ]);
  });

  /**
   * The separator has to be `..`: an ISO date is full of hyphens, so a hyphen
   * range would turn `2010-01-01..2020-12-31` into nonsense and silently drop
   * every date filter on the site.
   */
  it('parses a date range, hyphens in the dates and all', () => {
    expect(parse({ first_registered: '2010-01-01..2020-12-31' })).toEqual([
      { kind: 'date_range', key: 'first_registered', min: '2010-01-01', max: '2020-12-31' },
    ]);
    expect(parse({ first_registered: '2015-06-01..' })).toEqual([
      { kind: 'date_range', key: 'first_registered', min: '2015-06-01', max: null },
    ]);
    expect(parse({ first_registered: '..2015-06-01' })).toEqual([
      { kind: 'date_range', key: 'first_registered', min: null, max: '2015-06-01' },
    ]);
  });

  it('ignores a date that is not a date', () => {
    const parsed = parseFilters(schema, { first_registered: 'last Tuesday' });
    expect(parsed.filters).toEqual([]);
    expect(parsed.ignored).toEqual(['first_registered']);
  });

  it('parses a select as one_of and a multiselect as contains_any', () => {
    expect(parse({ make: 'Toyota,Honda' })).toEqual([
      { kind: 'one_of', key: 'make', values: ['Toyota', 'Honda'] },
    ]);
    expect(parse({ features: 'Sunroof' })).toEqual([
      { kind: 'contains_any', key: 'features', values: ['Sunroof'] },
    ]);
  });

  it('accepts repeated query parameters as well as a comma list', () => {
    expect(parse({ make: ['Toyota', 'Ford'] })).toEqual([
      { kind: 'one_of', key: 'make', values: ['Toyota', 'Ford'] },
    ]);
  });

  it('parses a boolean', () => {
    expect(parse({ customs_papers: 'true' })).toEqual([
      { kind: 'boolean', key: 'customs_papers', value: true },
    ]);
    expect(parse({ customs_papers: 'false' })).toEqual([
      { kind: 'boolean', key: 'customs_papers', value: false },
    ]);
  });

  it('ignores a key the category does not offer', () => {
    const parsed = parseFilters(schema, { colour: 'red', model: 'Corolla' });
    expect(parsed.filters).toEqual([]);
    expect(new Set(parsed.ignored)).toEqual(new Set(['colour', 'model']));
  });

  it('drops a choice that is not offered, and the whole filter if none survive', () => {
    expect(parse({ make: 'Toyota,Peugeot' })).toEqual([
      { kind: 'one_of', key: 'make', values: ['Toyota'] },
    ]);
    const parsed = parseFilters(schema, { make: 'Peugeot' });
    expect(parsed.filters).toEqual([]);
    expect(parsed.ignored).toEqual(['make']);
  });

  it('ignores a range that is not numbers', () => {
    const parsed = parseFilters(schema, { mileage: 'low-high' });
    expect(parsed.filters).toEqual([]);
    expect(parsed.ignored).toEqual(['mileage']);
  });

  it('ignores a boolean that is neither true nor false', () => {
    const parsed = parseFilters(schema, { customs_papers: 'yes' });
    expect(parsed.filters).toEqual([]);
    expect(parsed.ignored).toEqual(['customs_papers']);
  });

  it('ignores an empty value rather than filtering on nothing', () => {
    const parsed = parseFilters(schema, { make: '', mileage: ',,' });
    expect(parsed.filters).toEqual([]);
    expect(parsed.ignored).toEqual([]);
  });

  it('never produces a filter for a key outside the schema', () => {
    const parsed = parseFilters(schema, {
      'mileage; drop table lots': '1..2',
      "make') or 1=1 --": 'Toyota',
      ['__proto__']: 'x',
    });
    expect(parsed.filters).toEqual([]);
  });

  it('parses every filter in one query', () => {
    const parsed = parse({
      make: 'Toyota',
      mileage: '10000..200000',
      customs_papers: 'true',
      features: 'Sunroof,Leather seats',
    });
    expect(parsed.map((filter) => filter.kind)).toEqual([
      'one_of',
      'number_range',
      'boolean',
      'contains_any',
    ]);
  });
});
