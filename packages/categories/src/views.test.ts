import { describe, expect, it } from 'vitest';
import { parseSchemaDocument } from './schema-document.js';
import { cardSummary, formModel, specTable } from './views.js';
import { minimalSchema, sampleAttributes, sampleDocument } from './test-support.js';

describe('formModel', () => {
  it('groups the fields as the schema declared, in declaration order', () => {
    const groups = formModel(sampleDocument());
    expect(groups.map((group) => group.key)).toEqual(['identity', 'condition', 'extras']);
    expect(groups[0]?.fields.map((field) => field.key)).toEqual(['make', 'model', 'vin']);
  });

  it('does not hoist required fields above the order the schema chose', () => {
    const identity = formModel(sampleDocument())[0];
    expect(identity?.fields.map((field) => field.required)).toEqual([true, true, false]);
  });

  it('passes the browser the bounds it can enforce itself', () => {
    const fields = formModel(sampleDocument()).flatMap((group) => group.fields);
    const mileage = fields.find((field) => field.key === 'mileage');
    expect(mileage).toMatchObject({ type: 'number', unit: 'km', min: 0, max: 1_000_000 });
    const vin = fields.find((field) => field.key === 'vin');
    expect(vin).toMatchObject({
      maxLength: 17,
      pattern: '^[A-HJ-NPR-Z0-9]{17}$',
      sensitive: true,
      help: 'Seventeen characters, from the door frame',
    });
    const make = fields.find((field) => field.key === 'make');
    expect(make?.options).toEqual(['Toyota', 'Honda', 'Ford']);
  });

  it('leaves bounds null where the field has none', () => {
    const notes = formModel(sampleDocument())
      .flatMap((group) => group.fields)
      .find((field) => field.key === 'notes');
    expect(notes).toMatchObject({
      min: null,
      max: null,
      unit: null,
      pattern: null,
      maxLength: 500,
    });
  });
});

describe('specTable', () => {
  it('renders each group with the values the lot has', () => {
    const groups = specTable(sampleDocument(), sampleAttributes);
    expect(groups.map((group) => group.label)).toEqual([
      'Identity',
      'Condition and history',
      'Extras',
    ]);
    const identity = groups[0];
    expect(identity?.rows.map((row) => [row.label, row.value])).toEqual([
      ['Make', 'Toyota'],
      ['Model', 'Corolla'],
      ['Chassis number', '••••••••3456'],
    ]);
  });

  /**
   * A sensitive value is masked here, where everything that shows a lot passes
   * through, so no page has to remember to do it.
   */
  it('masks a sensitive value and never leaks it whole', () => {
    const rows = specTable(sampleDocument(), sampleAttributes).flatMap((group) => group.rows);
    const vin = rows.find((row) => row.key === 'vin');
    expect(vin?.value).not.toContain('JTDBR32E03');
    expect(vin?.value.endsWith('3456')).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(sampleAttributes.vin);
  });

  it('masks a short sensitive value completely', () => {
    const document = parseSchemaDocument(minimalSchema({ sensitive: true }));
    const rows = specTable(document, { thing: 'abcd' }).flatMap((group) => group.rows);
    expect(rows[0]?.value).toBe('••••');
  });

  it('formats numbers, booleans and multiselects for a reader', () => {
    const rows = specTable(sampleDocument(), sampleAttributes).flatMap((group) => group.rows);
    const by = (key: string): string | undefined => rows.find((row) => row.key === key)?.value;
    expect(by('mileage')).toBe('128,400');
    // A year is a label, not a quantity: the schema says so with `grouped`.
    expect(by('year')).toBe('2016');
    expect(by('customs_papers')).toBe('Yes');
    expect(by('features')).toBe('Leather seats, Sunroof');
  });

  it('carries the unit beside the number, not inside it', () => {
    const mileage = specTable(sampleDocument(), sampleAttributes)
      .flatMap((group) => group.rows)
      .find((row) => row.key === 'mileage');
    expect(mileage?.unit).toBe('km');
    expect(mileage?.value).not.toContain('km');
  });

  it('says No for false rather than leaving the row out', () => {
    const rows = specTable(sampleDocument(), {
      ...sampleAttributes,
      customs_papers: false,
    }).flatMap((group) => group.rows);
    expect(rows.find((row) => row.key === 'customs_papers')?.value).toBe('No');
  });

  it('leaves out missing, empty and unreadable values', () => {
    const rows = specTable(sampleDocument(), {
      make: 'Honda',
      model: '',
      notes: null,
      features: [],
    }).flatMap((group) => group.rows);
    expect(rows.map((row) => row.key)).toEqual(['make']);
  });

  it('leaves out a group with nothing under it', () => {
    const groups = specTable(sampleDocument(), { make: 'Honda' });
    expect(groups.map((group) => group.key)).toEqual(['identity']);
  });

  it('ignores an attribute the schema does not declare', () => {
    const rows = specTable(sampleDocument(), { make: 'Honda', colour: 'red' }).flatMap(
      (group) => group.rows,
    );
    expect(rows.map((row) => row.key)).toEqual(['make']);
  });
});

describe('cardSummary', () => {
  it('shows only the fields the schema marked for the card, in order', () => {
    expect(cardSummary(sampleDocument(), sampleAttributes)).toEqual([
      'Toyota',
      'Corolla',
      '128,400 km',
    ]);
  });

  it('stops at the limit', () => {
    expect(cardSummary(sampleDocument(), sampleAttributes, 2)).toEqual(['Toyota', 'Corolla']);
  });

  it('skips what the lot has not filled in', () => {
    expect(cardSummary(sampleDocument(), { model: 'Civic' })).toEqual(['Civic']);
  });
});
