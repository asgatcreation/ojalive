/**
 * A category's commercial and auction rules (design doc §9.4), and the
 * conversion into what the bid engine actually runs on.
 *
 * Three things are being translated here, and each has bitten someone
 * somewhere:
 *
 * - **Percentages become basis points.** "7.5%" is a decimal in the admin
 *   console and `750` everywhere after this boundary. A buyer's premium
 *   computed from a float is a rounding error in somebody's invoice.
 * - **Amounts become `bigint` kobo.** They may arrive as JSON numbers or as
 *   strings; they leave as `bigint`, which is the only money type past this
 *   point.
 * - **Seconds become milliseconds.** The admin console talks in seconds because
 *   people do; the engine works in milliseconds because the soft close is
 *   decided to the millisecond.
 */

import { z } from 'zod';
import type { Kobo } from '@ojalive/shared';
import { assertValidIncrementBands, type LotRules } from '@ojalive/bid-engine';

/** An amount in kobo, as a JSON number or a decimal string. */
const koboAmount = z.union([
  z.number().int().nonnegative(),
  z.string().regex(/^\d+$/, 'an amount in kobo must be a whole number'),
]);

/** A percentage with up to two decimal places, as people write it: 7.5. */
const percent = z
  .number()
  .min(0, 'a percentage cannot be negative')
  .max(100, 'a percentage cannot exceed 100');

export const categoryRulesSchema = z.object({
  increment_bands_kobo: z
    .array(
      z.object({
        /** Exclusive upper bound, or null for "everything above". */
        upTo: z.union([koboAmount, z.null()]),
        step: koboAmount,
      }),
    )
    .min(1)
    .max(12),
  deposit_percent: percent.default(10),
  buyers_premium_percent: percent.default(0),
  seller_commission_percent: percent.default(0),
  vat_percent: percent.default(7.5),
  soft_close: z.object({
    window_seconds: z.number().int().min(0).max(3_600),
    extension_seconds: z.number().int().min(0).max(3_600),
    max_total_extension_seconds: z.number().int().min(0).max(86_400),
  }),
  inspection_required: z.boolean().default(false),
  required_documents: z.array(z.string().min(1).max(40)).max(20).default([]),
  condition_template: z.string().min(1).max(60).optional(),
  delivery_options: z.array(z.string().min(1).max(40)).max(20).default([]),
  prohibited_checklist: z.string().min(1).max(60).optional(),
});

export type CategoryRulesDocument = z.infer<typeof categoryRulesSchema>;

export class CategoryRulesError extends Error {}

function toKobo(value: number | string): Kobo {
  return BigInt(value);
}

/** Percent as basis points: 7.5 becomes 750, exactly, with no float left over. */
export function toBasisPoints(value: number): number {
  const scaled = value * 100;
  const points = Math.round(scaled);
  // `Math.round` always returns an integer, so the guard has to be on the input
  // rather than the output: 7.555% would otherwise become 756 basis points
  // silently, and a silently rounded fee is a wrong invoice. The tolerance is
  // for binary floating point (2.33 * 100 is 233.00000000000003), not for
  // genuinely finer percentages.
  if (!Number.isFinite(scaled) || Math.abs(scaled - points) > 1e-9) {
    throw new CategoryRulesError(
      `${String(value)}% is finer than basis points; use at most two decimal places`,
    );
  }
  if (points < 0 || points > 10_000) {
    throw new CategoryRulesError(`${String(value)}% is not a usable percentage`);
  }
  return points;
}

/**
 * Parse a rules document, or throw with every problem listed. Called when rules
 * are saved, and again when they are frozen onto a lot.
 */
export function parseCategoryRules(input: unknown): CategoryRulesDocument {
  const parsed = categoryRulesSchema.safeParse(input);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new CategoryRulesError(`These category rules cannot be saved — ${problems}`);
  }

  const document = parsed.data;
  const { window_seconds, extension_seconds, max_total_extension_seconds } = document.soft_close;
  if (extension_seconds > max_total_extension_seconds) {
    throw new CategoryRulesError(
      'the soft-close extension cannot be longer than the total extension cap',
    );
  }
  if (window_seconds > 0 && extension_seconds === 0) {
    throw new CategoryRulesError(
      'a soft-close window with no extension would do nothing; set an extension or no window',
    );
  }

  // The increment table is checked by the engine's own validator, so a category
  // cannot be published with a table that would leave a price with no increment.
  assertValidIncrementBands(toLotRules(document).incrementBands);
  return document;
}

/** The engine's view: `bigint` kobo and milliseconds. */
export function toLotRules(document: CategoryRulesDocument): LotRules {
  return {
    incrementBands: document.increment_bands_kobo.map((band) => ({
      upToKobo: band.upTo === null ? null : toKobo(band.upTo),
      stepKobo: toKobo(band.step),
    })),
    softClose: {
      windowMillis: document.soft_close.window_seconds * 1_000,
      extensionMillis: document.soft_close.extension_seconds * 1_000,
      maxTotalExtensionMillis: document.soft_close.max_total_extension_seconds * 1_000,
    },
  };
}

/** The money rules, in the integer form the invoicing code will want. */
export interface CommercialTerms {
  readonly depositBasisPoints: number;
  readonly buyersPremiumBasisPoints: number;
  readonly sellerCommissionBasisPoints: number;
  readonly vatBasisPoints: number;
  readonly inspectionRequired: boolean;
  readonly requiredDocuments: readonly string[];
  readonly deliveryOptions: readonly string[];
  readonly conditionTemplate: string | null;
  readonly prohibitedChecklist: string | null;
}

export function toCommercialTerms(document: CategoryRulesDocument): CommercialTerms {
  return {
    depositBasisPoints: toBasisPoints(document.deposit_percent),
    buyersPremiumBasisPoints: toBasisPoints(document.buyers_premium_percent),
    sellerCommissionBasisPoints: toBasisPoints(document.seller_commission_percent),
    vatBasisPoints: toBasisPoints(document.vat_percent),
    inspectionRequired: document.inspection_required,
    requiredDocuments: document.required_documents,
    deliveryOptions: document.delivery_options,
    conditionTemplate: document.condition_template ?? null,
    prohibitedChecklist: document.prohibited_checklist ?? null,
  };
}
