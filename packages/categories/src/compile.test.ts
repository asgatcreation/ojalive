import { describe, expect, it } from 'vitest';
import {
  compileAttributeValidator,
  createValidatorCache,
  validateAttributes,
  type AttributeResult,
} from './compile.js';
import { parseSchemaDocument } from './schema-document.js';
import { minimalSchema, sampleAttributes, sampleDocument } from './test-support.js';

function check(attributes: unknown): AttributeResult {
  return validateAttributes(compileAttributeValidator(sampleDocument()), attributes);
}

function messagesFor(result: AttributeResult, key: string): string[] {
  return result.ok ? [] : result.problems.filter((p) => p.key === key).map((p) => p.message);
}

describe('compileAttributeValidator', () => {
  it('accepts a complete, correct set of attributes', () => {
    const result = check(sampleAttributes);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.attributes['model']).toBe('Corolla');
  });

  it('accepts a lot that omits the optional fields', () => {
    const result = check({ make: 'Honda', model: 'Civic' });
    expect(result.ok).toBe(true);
  });

  it('refuses a lot missing a required field', () => {
    const result = check({ make: 'Honda' });
    expect(result.ok).toBe(false);
    expect(messagesFor(result, 'model')).not.toEqual([]);
  });

  /**
   * The central discipline: a lot cannot carry an attribute its schema version
   * does not declare. Adding a field means publishing a new version.
   */
  it('refuses an attribute the schema does not declare', () => {
    const result = check({ ...sampleAttributes, colour: 'red' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(
        result.problems.some(
          (problem) =>
            problem.message.toLowerCase().includes('unrecognized') || problem.key === 'colour',
        ),
      ).toBe(true);
    }
  });

  it('refuses a choice that is not offered', () => {
    expect(check({ make: 'Peugeot', model: 'Civic' }).ok).toBe(false);
  });

  it('refuses a number outside its declared bounds', () => {
    expect(check({ ...sampleAttributes, mileage: -1 }).ok).toBe(false);
    expect(check({ ...sampleAttributes, mileage: 2_000_000 }).ok).toBe(false);
  });

  it('refuses a fraction where the schema asked for a whole number', () => {
    const result = check({ ...sampleAttributes, mileage: 120.5 });
    expect(result.ok).toBe(false);
    expect(messagesFor(result, 'mileage')).toContain('Mileage must be a whole number');
  });

  it('refuses a value of the wrong type', () => {
    expect(check({ ...sampleAttributes, mileage: '128400' }).ok).toBe(false);
    expect(check({ ...sampleAttributes, customs_papers: 'true' }).ok).toBe(false);
  });

  it('refuses a date that is not a date, and one outside the declared range', () => {
    expect(check({ ...sampleAttributes, first_registered: '01/03/2014' }).ok).toBe(false);
    expect(check({ ...sampleAttributes, first_registered: '1980-01-01' }).ok).toBe(false);
    expect(check({ ...sampleAttributes, first_registered: '2031-01-01' }).ok).toBe(false);
  });

  it('enforces the multiselect bounds and refuses repeats', () => {
    expect(
      check({ ...sampleAttributes, features: ['Leather seats', 'Sunroof', 'Reverse camera'] }).ok,
    ).toBe(false);
    expect(check({ ...sampleAttributes, features: ['Sunroof', 'Sunroof'] }).ok).toBe(false);
    expect(check({ ...sampleAttributes, features: ['Spoiler'] }).ok).toBe(false);
    expect(check({ ...sampleAttributes, features: [] }).ok).toBe(true);
  });

  it('refuses text that fails the field pattern', () => {
    expect(check({ ...sampleAttributes, vin: 'not-a-chassis' }).ok).toBe(false);
  });

  /**
   * The length cap is applied before the pattern, so a staff-written regular
   * expression can only ever backtrack over a bounded string. A long value is
   * therefore rejected on length — cheaply — rather than by running the pattern
   * over it.
   */
  it('caps text length before the pattern runs', () => {
    const document = parseSchemaDocument(
      minimalSchema({ validation: { pattern: '^[a-z]+$', maxLength: 10 } }),
    );
    const result = validateAttributes(compileAttributeValidator(document), {
      thing: 'a'.repeat(5_000),
    });
    expect(result.ok).toBe(false);
    expect(messagesFor(result, 'thing')).toContain('Thing must be 10 characters or fewer');
    expect(messagesFor(result, 'thing')).not.toContain('Thing is not in the right format');
  });

  it('enforces a minimum text length when the schema asks for one', () => {
    const document = parseSchemaDocument(
      minimalSchema({ validation: { minLength: 3, maxLength: 20 } }),
    );
    const validator = compileAttributeValidator(document);
    expect(validateAttributes(validator, { thing: 'ab' }).ok).toBe(false);
    expect(validateAttributes(validator, { thing: 'abc' }).ok).toBe(true);
  });

  it('names the field in every problem it reports', () => {
    const result = check({ mileage: -1, first_registered: 'nope' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(new Set(result.problems.map((problem) => problem.key))).toEqual(
        new Set(['model', 'make', 'mileage', 'first_registered']),
      );
    }
  });
});

describe('createValidatorCache', () => {
  it('compiles once per schema version and reuses it', () => {
    const cache = createValidatorCache();
    const document = sampleDocument();
    const first = cache.forVersion('version-1', document);
    const second = cache.forVersion('version-1', document);
    expect(second).toBe(first);
    expect(cache.size()).toBe(1);
  });

  it('keeps versions apart, because a new version is a different validator', () => {
    const cache = createValidatorCache();
    const wide = parseSchemaDocument(minimalSchema({ validation: { maxLength: 100 } }));
    const narrow = parseSchemaDocument(minimalSchema({ validation: { maxLength: 2 } }));
    const v1 = cache.forVersion('version-1', wide);
    const v2 = cache.forVersion('version-2', narrow);
    expect(v2).not.toBe(v1);
    expect(cache.size()).toBe(2);
    expect(validateAttributes(v1, { thing: 'abcdef' }).ok).toBe(true);
    expect(validateAttributes(v2, { thing: 'abcdef' }).ok).toBe(false);
  });
});
