import { describe, expect, it } from 'vitest';
import {
  CategorySchemaError,
  parseSchemaDocument,
  patternSchema,
  sensitiveKeys,
} from './schema-document.js';
import { minimalSchema, sampleDocument, sampleSchema } from './test-support.js';

/**
 * The meta-schema is the one place where being strict is cheap and being loose
 * is expensive: a bad document does not spoil one request, it breaks every lot
 * in the category. So most of these tests are rejections.
 */
describe('parseSchemaDocument', () => {
  it('accepts a document staff could reasonably type', () => {
    const document = sampleDocument();
    expect(document.fields.map((field) => field.key)).toEqual([
      'make',
      'model',
      'vin',
      'mileage',
      'year',
      'customs_papers',
      'first_registered',
      'features',
      'notes',
    ]);
  });

  it('fills in the defaults a schema need not state', () => {
    const document = parseSchemaDocument(minimalSchema({}));
    const [field] = document.fields;
    expect(field).toMatchObject({
      required: false,
      sensitive: false,
      showOnCard: false,
      filterable: false,
    });
    expect(field?.type === 'text' ? field.validation.maxLength : null).toBe(200);
  });

  it('lists every problem rather than the first', () => {
    let message = '';
    try {
      parseSchemaDocument({
        groups: [{ key: 'main', label: 'Main' }],
        fields: [
          { key: 'a', label: 'A', group: 'nowhere', type: 'boolean' },
          { key: 'a', label: 'A again', group: 'main', type: 'boolean' },
        ],
      });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('duplicate field key: a');
    expect(message).toContain('which is not declared');
  });

  it('throws CategorySchemaError, not a raw zod error', () => {
    expect(() => parseSchemaDocument({})).toThrow(CategorySchemaError);
  });

  it.each([
    [
      'a field key with capitals',
      {
        groups: [{ key: 'main', label: 'Main' }],
        fields: [{ key: 'VIN', label: 'VIN', group: 'main', type: 'boolean' }],
      },
    ],
    [
      'a field in a group nobody declared',
      {
        groups: [{ key: 'main', label: 'Main' }],
        fields: [{ key: 'thing', label: 'Thing', group: 'other', type: 'boolean' }],
      },
    ],
    [
      'no groups at all',
      { groups: [], fields: [{ key: 'thing', label: 'Thing', group: 'main', type: 'boolean' }] },
    ],
    ['no fields at all', { groups: [{ key: 'main', label: 'Main' }], fields: [] }],
    ['a select with one option', minimalSchema({ type: 'select', options: ['only'] })],
    ['a select with duplicate options', minimalSchema({ type: 'select', options: ['a', 'a'] })],
    [
      'a number whose minimum is above its maximum',
      minimalSchema({ type: 'number', validation: { min: 10, max: 1 } }),
    ],
    [
      'a filter style on a field that is not filterable',
      minimalSchema({ type: 'boolean', filterStyle: 'toggle' }),
    ],
    [
      'a range filter on a select',
      minimalSchema({
        type: 'select',
        options: ['a', 'b'],
        filterable: true,
        filterStyle: 'range',
      }),
    ],
    [
      'a chips filter on a number',
      minimalSchema({ type: 'number', validation: {}, filterable: true, filterStyle: 'chips' }),
    ],
    ['any filter style on free text', minimalSchema({ filterable: true, filterStyle: 'chips' })],
    ['an unknown field type', minimalSchema({ type: 'colour' })],
    [
      'a date bound that is not a date',
      minimalSchema({ type: 'date', validation: { min: 'last Tuesday' } }),
    ],
  ])('refuses %s', (_label, document) => {
    expect(() => parseSchemaDocument(document)).toThrow(CategorySchemaError);
  });

  it('refuses duplicate group keys', () => {
    expect(() =>
      parseSchemaDocument({
        groups: [
          { key: 'main', label: 'Main' },
          { key: 'main', label: 'Main again' },
        ],
        fields: [{ key: 'thing', label: 'Thing', group: 'main', type: 'boolean' }],
      }),
    ).toThrow(/group keys must be unique/);
  });

  it('keeps the document unchanged when it parses', () => {
    // Parsing adds defaults but must not drop or rewrite what was written.
    const document = sampleDocument();
    const written = sampleSchema.fields.find((field) => field.key === 'mileage');
    const parsed = document.fields.find((field) => field.key === 'mileage');
    expect(parsed?.type).toBe('number');
    expect(parsed?.type === 'number' ? parsed.unit : null).toBe('km');
    expect(written?.label).toBe(parsed?.label);
  });
});

/**
 * A staff-written regular expression runs on the server for every submitted
 * lot, so the guard is a denial-of-service defence, not a formatting nicety.
 */
describe('patternSchema', () => {
  it('accepts an ordinary anchored pattern', () => {
    expect(patternSchema.safeParse('^[A-HJ-NPR-Z0-9]{17}$').success).toBe(true);
  });

  it('refuses a pattern that does not compile', () => {
    expect(patternSchema.safeParse('([a-z').success).toBe(false);
  });

  it.each(['(a+)+$', '(a*)*b', '([a-z]+)+', '(\\d{2,})+'])(
    'refuses the nested quantifier %s',
    (pattern) => {
      const result = patternSchema.safeParse(pattern);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toContain('nested quantifiers');
      }
    },
  );

  it('refuses a pattern longer than 200 characters', () => {
    expect(patternSchema.safeParse(`^${'a'.repeat(250)}$`).success).toBe(false);
  });

  it('refuses a pattern inside a published document too', () => {
    expect(() =>
      parseSchemaDocument(minimalSchema({ validation: { pattern: '(a+)+$', maxLength: 50 } })),
    ).toThrow(CategorySchemaError);
  });
});

describe('sensitiveKeys', () => {
  it('names the fields that must be encrypted and masked', () => {
    expect(sensitiveKeys(sampleDocument())).toEqual(['vin']);
  });

  it('is empty when nothing is sensitive', () => {
    expect(sensitiveKeys(parseSchemaDocument(minimalSchema({})))).toEqual([]);
  });
});
