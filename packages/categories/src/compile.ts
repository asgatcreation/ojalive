/**
 * Turning a category's schema document into a zod validator for
 * `lots.attributes`.
 *
 * This is the heart of the claim that a new category needs no code: the same
 * compiled validator is the server's gate on submission and the client's
 * instant feedback, and neither of them contains a line about vehicles or
 * phones (design doc §9.2).
 *
 * Two deliberate choices:
 *
 * - **Unknown keys are refused.** A lot cannot carry an attribute its schema
 *   version does not declare. Adding a field means publishing a new version,
 *   which is exactly the discipline §9.3 asks for, and it stops a typo in a
 *   form from silently becoming a permanent column of junk.
 * - **Text is length-capped before any pattern runs.** The cap comes from the
 *   schema (default 200 characters), so a staff-written regular expression can
 *   only ever backtrack over a bounded string.
 */

import { z } from 'zod';
import type { CategoryField, CategorySchemaDocument } from './schema-document.js';

export type AttributeValidator = z.ZodType<Record<string, unknown>>;

function textValidator(field: Extract<CategoryField, { type: 'text' }>): z.ZodType<string> {
  const { pattern, minLength, maxLength } = field.validation;
  // The cap is applied first, so a pattern never sees an unbounded string.
  let schema = z
    .string()
    .max(maxLength, `${field.label} must be ${String(maxLength)} characters or fewer`);
  if (minLength !== undefined) {
    schema = schema.min(
      minLength,
      `${field.label} must be at least ${String(minLength)} characters`,
    );
  }
  if (pattern === undefined) return schema;
  const expression = new RegExp(pattern, 'u');
  return schema.refine(
    (value) => expression.test(value),
    `${field.label} is not in the right format`,
  );
}

function numberValidator(field: Extract<CategoryField, { type: 'number' }>): z.ZodType<number> {
  const { min, max, integer } = field.validation;
  let schema = integer
    ? z.number().int(`${field.label} must be a whole number`)
    : z.number().finite();
  if (min !== undefined) schema = schema.min(min, `${field.label} must be at least ${String(min)}`);
  if (max !== undefined) schema = schema.max(max, `${field.label} must be at most ${String(max)}`);
  return schema;
}

function dateValidator(field: Extract<CategoryField, { type: 'date' }>): z.ZodType<string> {
  const { min, max } = field.validation;
  let schema = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${field.label} must be a date (YYYY-MM-DD)`);
  if (min !== undefined) {
    schema = schema.refine((value) => value >= min, `${field.label} cannot be before ${min}`);
  }
  if (max !== undefined) {
    schema = schema.refine((value) => value <= max, `${field.label} cannot be after ${max}`);
  }
  return schema;
}

function multiSelectValidator(
  field: Extract<CategoryField, { type: 'multiselect' }>,
): z.ZodType<string[]> {
  const allowed = new Set(field.options);
  const { minChosen, maxChosen } = field.validation;
  let schema = z
    .array(z.string())
    .refine(
      (values) => values.every((value) => allowed.has(value)),
      `${field.label} contains a choice that is not offered`,
    )
    .refine((values) => new Set(values).size === values.length, `${field.label} has a repeat`);
  if (minChosen > 0) {
    schema = schema.refine(
      (values) => values.length >= minChosen,
      `choose at least ${String(minChosen)} for ${field.label}`,
    );
  }
  if (maxChosen !== undefined) {
    schema = schema.refine(
      (values) => values.length <= maxChosen,
      `choose at most ${String(maxChosen)} for ${field.label}`,
    );
  }
  return schema;
}

function validatorFor(field: CategoryField): z.ZodType<unknown> {
  switch (field.type) {
    case 'text':
      return textValidator(field);
    case 'longtext':
      return z
        .string()
        .max(
          field.validation.maxLength,
          `${field.label} must be ${String(field.validation.maxLength)} characters or fewer`,
        );
    case 'number':
      return numberValidator(field);
    case 'select': {
      const allowed = new Set(field.options);
      return z
        .string()
        .refine((value) => allowed.has(value), `${field.label} must be one of the offered choices`);
    }
    case 'multiselect':
      return multiSelectValidator(field);
    case 'boolean':
      return z.boolean();
    case 'date':
      return dateValidator(field);
  }
}

/**
 * Compile the validator for one schema version.
 *
 * Not cheap — it builds a zod schema per field — which is why
 * `createValidatorCache` exists and why callers key it by schema version id
 * rather than by category: a version is immutable, so its validator can be
 * cached for the life of the process without any invalidation logic.
 */
export function compileAttributeValidator(document: CategorySchemaDocument): AttributeValidator {
  const shape: Record<string, z.ZodType<unknown>> = {};
  for (const field of document.fields) {
    const validator = validatorFor(field);
    shape[field.key] = field.required ? validator : validator.optional();
  }
  return z.strictObject(shape);
}

export interface ValidatorCache {
  /** Compile once per schema version id, then reuse. */
  readonly forVersion: (
    schemaVersionId: string,
    document: CategorySchemaDocument,
  ) => AttributeValidator;
  readonly size: () => number;
}

export function createValidatorCache(): ValidatorCache {
  const cache = new Map<string, AttributeValidator>();
  return {
    forVersion: (schemaVersionId, document) => {
      const existing = cache.get(schemaVersionId);
      if (existing !== undefined) return existing;
      const compiled = compileAttributeValidator(document);
      cache.set(schemaVersionId, compiled);
      return compiled;
    },
    size: () => cache.size,
  };
}

export interface AttributeProblem {
  readonly key: string;
  readonly message: string;
}

export type AttributeResult =
  | { readonly ok: true; readonly attributes: Record<string, unknown> }
  | { readonly ok: false; readonly problems: readonly AttributeProblem[] };

/**
 * Validate a lot's attributes, returning problems a seller can act on.
 *
 * Messages are per field and in plain words, because the person reading them is
 * filling in a form on a phone, not debugging a schema.
 */
export function validateAttributes(
  validator: AttributeValidator,
  attributes: unknown,
): AttributeResult {
  const parsed = validator.safeParse(attributes);
  if (parsed.success) return { ok: true, attributes: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.map((issue) => ({
      key: issue.path.map(String).join('.') || '_',
      message: issue.message,
    })),
  };
}
