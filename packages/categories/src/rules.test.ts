import { describe, expect, it } from 'vitest';
import {
  CategoryRulesError,
  parseCategoryRules,
  toBasisPoints,
  toCommercialTerms,
  toLotRules,
} from './rules.js';
import { sampleRules, sampleRulesDocument } from './test-support.js';

function rulesWith(overrides: Record<string, unknown>): Record<string, unknown> {
  return { ...sampleRules, ...overrides };
}

describe('toBasisPoints', () => {
  it.each([
    [0, 0],
    [7.5, 750],
    [10, 1_000],
    [0.01, 1],
    [100, 10_000],
    [2.33, 233],
    // 1.15 * 100 is 114.99999999999999 in binary floating point, so this one
    // only works because the conversion rounds rather than truncates.
    [1.15, 115],
  ])('turns %s percent into %s basis points', (percent, points) => {
    expect(toBasisPoints(percent)).toBe(points);
  });

  /**
   * The whole reason this function exists: 7.5% of ₦1,000,000 computed from the
   * float is a rounding error in somebody's invoice, so the percentage stops
   * being a float at this boundary.
   */
  it('leaves no float behind', () => {
    const points = toBasisPoints(7.5);
    expect(Number.isInteger(points)).toBe(true);
    expect((1_000_000_00n * BigInt(points)) / 10_000n).toBe(7_500_000n);
  });

  it.each([-1, 101, 0.001])('refuses %s', (percent) => {
    expect(() => toBasisPoints(percent)).toThrow(CategoryRulesError);
  });
});

describe('parseCategoryRules', () => {
  it('accepts a complete rules document', () => {
    const document = sampleRulesDocument();
    expect(document.deposit_percent).toBe(10);
    expect(document.increment_bands_kobo).toHaveLength(2);
  });

  it('applies the defaults an admin form need not fill in', () => {
    const document = parseCategoryRules({
      increment_bands_kobo: [{ upTo: null, step: 100_000 }],
      soft_close: { window_seconds: 0, extension_seconds: 0, max_total_extension_seconds: 0 },
    });
    expect(document.deposit_percent).toBe(10);
    expect(document.vat_percent).toBe(7.5);
    expect(document.buyers_premium_percent).toBe(0);
    expect(document.required_documents).toEqual([]);
  });

  it('accepts amounts written as strings, because JSON numbers lose kobo', () => {
    const document = parseCategoryRules(
      rulesWith({
        increment_bands_kobo: [
          { upTo: '10000000', step: '100000' },
          { upTo: null, step: '1000000' },
        ],
      }),
    );
    expect(toLotRules(document).incrementBands[0]?.stepKobo).toBe(100_000n);
  });

  it('refuses an amount that is not a whole number of kobo', () => {
    expect(() =>
      parseCategoryRules(rulesWith({ increment_bands_kobo: [{ upTo: null, step: 1.5 }] })),
    ).toThrow(CategoryRulesError);
    expect(() =>
      parseCategoryRules(rulesWith({ increment_bands_kobo: [{ upTo: null, step: '1.50' }] })),
    ).toThrow(CategoryRulesError);
  });

  it('refuses an extension longer than the total cap', () => {
    expect(() =>
      parseCategoryRules(
        rulesWith({
          soft_close: {
            window_seconds: 120,
            extension_seconds: 600,
            max_total_extension_seconds: 300,
          },
        }),
      ),
    ).toThrow(/cannot be longer than the total extension cap/);
  });

  /** A window with no extension is a setting that looks on and does nothing. */
  it('refuses a soft-close window with no extension', () => {
    expect(() =>
      parseCategoryRules(
        rulesWith({
          soft_close: {
            window_seconds: 120,
            extension_seconds: 0,
            max_total_extension_seconds: 1_800,
          },
        }),
      ),
    ).toThrow(/would do nothing/);
  });

  it('accepts no soft close at all', () => {
    const document = parseCategoryRules(
      rulesWith({
        soft_close: { window_seconds: 0, extension_seconds: 0, max_total_extension_seconds: 0 },
      }),
    );
    expect(toLotRules(document).softClose.windowMillis).toBe(0);
  });

  /**
   * The increment table goes through the engine's own validator, so a category
   * cannot be published with a table that would leave some price with no
   * increment to add.
   */
  it('refuses an increment table the engine would reject', () => {
    expect(() =>
      parseCategoryRules(
        rulesWith({ increment_bands_kobo: [{ upTo: 10_000_000, step: 100_000 }] }),
      ),
    ).toThrow();
    expect(() =>
      parseCategoryRules(
        rulesWith({
          increment_bands_kobo: [
            { upTo: null, step: 100_000 },
            { upTo: 10_000_000, step: 1_000_000 },
          ],
        }),
      ),
    ).toThrow();
  });

  it.each([
    ['a negative percentage', { deposit_percent: -1 }],
    ['a percentage above 100', { buyers_premium_percent: 101 }],
    ['no increment bands', { increment_bands_kobo: [] }],
    [
      'a soft-close window beyond an hour',
      {
        soft_close: {
          window_seconds: 7_200,
          extension_seconds: 60,
          max_total_extension_seconds: 1_800,
        },
      },
    ],
  ])('refuses %s', (_label, overrides) => {
    expect(() => parseCategoryRules(rulesWith(overrides))).toThrow(CategoryRulesError);
  });
});

describe('toLotRules', () => {
  it('gives the engine bigint kobo and milliseconds', () => {
    const rules = toLotRules(sampleRulesDocument());
    expect(rules.incrementBands).toEqual([
      { upToKobo: 10_000_000n, stepKobo: 100_000n },
      { upToKobo: null, stepKobo: 1_000_000n },
    ]);
    expect(rules.softClose).toEqual({
      windowMillis: 120_000,
      extensionMillis: 120_000,
      maxTotalExtensionMillis: 1_800_000,
    });
  });

  it('never leaves a number where money should be', () => {
    for (const band of toLotRules(sampleRulesDocument()).incrementBands) {
      expect(typeof band.stepKobo).toBe('bigint');
      expect(band.upToKobo === null || typeof band.upToKobo === 'bigint').toBe(true);
    }
  });
});

describe('toCommercialTerms', () => {
  it('turns every percentage into basis points', () => {
    expect(toCommercialTerms(sampleRulesDocument())).toEqual({
      depositBasisPoints: 1_000,
      buyersPremiumBasisPoints: 750,
      sellerCommissionBasisPoints: 1_000,
      vatBasisPoints: 750,
      inspectionRequired: false,
      requiredDocuments: [],
      deliveryOptions: ['pickup_lagos'],
      conditionTemplate: null,
      prohibitedChecklist: null,
    });
  });

  it('carries the operational rules through unchanged', () => {
    const terms = toCommercialTerms(
      parseCategoryRules(
        rulesWith({
          inspection_required: true,
          required_documents: ['inspection', 'manifest'],
          condition_template: 'vehicle_grade',
          prohibited_checklist: 'vehicle_prohibited',
        }),
      ),
    );
    expect(terms.inspectionRequired).toBe(true);
    expect(terms.requiredDocuments).toEqual(['inspection', 'manifest']);
    expect(terms.conditionTemplate).toBe('vehicle_grade');
    expect(terms.prohibitedChecklist).toBe('vehicle_prohibited');
  });
});
