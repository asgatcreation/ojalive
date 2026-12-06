/**
 * The shape of a category's attribute schema — a schema for schemas.
 *
 * A category schema is **data**, written by staff in the admin console, so it
 * arrives from outside the code like any other input and is validated like any
 * other input. The difference is what happens if it is wrong: a bad schema
 * document does not corrupt one request, it breaks every lot in that category.
 * So it is checked once, thoroughly, at the moment it is published, and after
 * that it is immutable (design doc §9.3).
 *
 * See docs/MILESTONE-1-DESIGN.md §9.1 for the worked example.
 */

import { z } from 'zod';

/** Field keys become JSONB keys and query parameters, so they are restricted. */
export const fieldKeySchema = z
  .string()
  .regex(/^[a-z][a-z0-9_]{0,39}$/, 'a field key is lowercase letters, digits and underscores');

/** Units we are willing to display. A free-text unit becomes a typo on a lot page. */
export const UNITS = [
  'km',
  'miles',
  'GB',
  'TB',
  'MB',
  'cm',
  'mm',
  'inch',
  'kVA',
  'kW',
  'kg',
  'g',
  'carat',
  'litre',
  'hours',
  'cycles',
  'percent',
  'seats',
  'pages',
] as const;

export const FILTER_STYLES = ['range', 'chips', 'toggle', 'select'] as const;

/**
 * A user-supplied regular expression, with two limits.
 *
 * Staff can type a pattern into the admin console, and that pattern then runs
 * on the server for every submitted lot. An innocent-looking expression like
 * `(a+)+$` backtracks catastrophically, so this is a denial-of-service surface
 * rather than a formatting convenience. Two defences, neither of them clever:
 * the pattern must compile and stay short, and nested quantifiers — the shape
 * that causes exponential backtracking — are refused outright. Inputs are also
 * length-capped before the pattern ever runs (see `compile.ts`), which bounds
 * the work even for a pattern that slips through.
 */
const NESTED_QUANTIFIER = /[+*}]\s*\)\s*[+*{]/;

export const patternSchema = z
  .string()
  .min(1)
  .max(200, 'a validation pattern must be under 200 characters')
  .refine((value) => {
    try {
      new RegExp(value, 'u');
      return true;
    } catch {
      return false;
    }
  }, 'not a valid regular expression')
  .refine(
    (value) => !NESTED_QUANTIFIER.test(value),
    'nested quantifiers such as (a+)+ can backtrack catastrophically; rewrite the pattern',
  );

const commonFields = {
  key: fieldKeySchema,
  label: z.string().min(1).max(80),
  /** Must name a group declared in the same document. Checked below. */
  group: fieldKeySchema,
  required: z.boolean().default(false),
  help: z.string().max(200).optional(),
  /**
   * Encrypted at rest and masked in every view and log — an IMEI, a chassis
   * number. Declared here so the storage layer does not have to guess.
   */
  sensitive: z.boolean().default(false),
  showOnCard: z.boolean().default(false),
  filterable: z.boolean().default(false),
  filterStyle: z.enum(FILTER_STYLES).optional(),
};

const textField = z.object({
  ...commonFields,
  type: z.literal('text'),
  validation: z
    .object({
      pattern: patternSchema.optional(),
      minLength: z.number().int().min(0).max(5_000).optional(),
      maxLength: z.number().int().min(1).max(5_000).default(200),
    })
    .default({ maxLength: 200 }),
});

const longTextField = z.object({
  ...commonFields,
  type: z.literal('longtext'),
  validation: z
    .object({ maxLength: z.number().int().min(1).max(20_000).default(5_000) })
    .default({ maxLength: 5_000 }),
});

const numberField = z.object({
  ...commonFields,
  type: z.literal('number'),
  unit: z.enum(UNITS).optional(),
  /**
   * Thousands separators. True for almost everything — 128400 km is unreadable
   * — and false for the numbers that are really labels: a year is 2016, never
   * 2,016. The schema says which, because only the person who wrote the field
   * knows what the number means.
   */
  grouped: z.boolean().default(true),
  validation: z.object({
    min: z.number().optional(),
    max: z.number().optional(),
    integer: z.boolean().default(false),
  }),
});

const selectField = z.object({
  ...commonFields,
  type: z.literal('select'),
  options: z.array(z.string().min(1).max(80)).min(2).max(200),
});

const multiSelectField = z.object({
  ...commonFields,
  type: z.literal('multiselect'),
  options: z.array(z.string().min(1).max(80)).min(2).max(200),
  validation: z
    .object({
      minChosen: z.number().int().min(0).max(200).default(0),
      maxChosen: z.number().int().min(1).max(200).optional(),
    })
    .default({ minChosen: 0 }),
});

const booleanField = z.object({ ...commonFields, type: z.literal('boolean') });

const dateField = z.object({
  ...commonFields,
  type: z.literal('date'),
  validation: z
    .object({
      /** ISO dates, because a lot page shows them in Africa/Lagos. */
      min: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      max: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    })
    .default({}),
});

export const fieldSchema = z.discriminatedUnion('type', [
  textField,
  longTextField,
  numberField,
  selectField,
  multiSelectField,
  booleanField,
  dateField,
]);

export type CategoryField = z.infer<typeof fieldSchema>;
export type FieldType = CategoryField['type'];

export const groupSchema = z.object({
  key: fieldKeySchema,
  label: z.string().min(1).max(80),
});

export type CategoryGroup = z.infer<typeof groupSchema>;

/**
 * The whole document, with the cross-field rules that a per-field schema cannot
 * express: unique keys, groups that exist, and filter styles that make sense for
 * the field's type.
 */
export const schemaDocumentSchema = z
  .object({
    groups: z.array(groupSchema).min(1).max(20),
    fields: z.array(fieldSchema).min(1).max(120),
  })
  .superRefine((document, ctx) => {
    const groupKeys = new Set(document.groups.map((group) => group.key));
    if (groupKeys.size !== document.groups.length) {
      ctx.addIssue({ code: 'custom', message: 'group keys must be unique', path: ['groups'] });
    }

    const seen = new Set<string>();
    for (const [index, field] of document.fields.entries()) {
      if (seen.has(field.key)) {
        ctx.addIssue({
          code: 'custom',
          message: `duplicate field key: ${field.key}`,
          path: ['fields', index, 'key'],
        });
      }
      seen.add(field.key);

      if (!groupKeys.has(field.group)) {
        ctx.addIssue({
          code: 'custom',
          message: `field ${field.key} is in group ${field.group}, which is not declared`,
          path: ['fields', index, 'group'],
        });
      }

      if (field.filterStyle !== undefined && !field.filterable) {
        ctx.addIssue({
          code: 'custom',
          message: `field ${field.key} has a filter style but is not filterable`,
          path: ['fields', index, 'filterStyle'],
        });
      }

      const style = field.filterStyle;
      if (style !== undefined && !styleSuitsType(field.type, style)) {
        ctx.addIssue({
          code: 'custom',
          message: `a ${field.type} field cannot be filtered as "${style}"`,
          path: ['fields', index, 'filterStyle'],
        });
      }

      if (field.type === 'number') {
        const { min, max } = field.validation;
        if (min !== undefined && max !== undefined && min > max) {
          ctx.addIssue({
            code: 'custom',
            message: `field ${field.key} has a minimum above its maximum`,
            path: ['fields', index, 'validation'],
          });
        }
      }

      if (field.type === 'select' || field.type === 'multiselect') {
        if (new Set(field.options).size !== field.options.length) {
          ctx.addIssue({
            code: 'custom',
            message: `field ${field.key} has duplicate options`,
            path: ['fields', index, 'options'],
          });
        }
      }
    }
  });

export type CategorySchemaDocument = z.infer<typeof schemaDocumentSchema>;

function styleSuitsType(type: FieldType, style: (typeof FILTER_STYLES)[number]): boolean {
  switch (type) {
    case 'number':
    case 'date':
      return style === 'range';
    case 'select':
      return style === 'chips' || style === 'select';
    case 'multiselect':
      return style === 'chips';
    case 'boolean':
      return style === 'toggle';
    case 'text':
    case 'longtext':
      return false;
  }
}

export class CategorySchemaError extends Error {}

/**
 * Parse a schema document, or throw with every problem listed.
 *
 * Called when a version is published, never per request: a published version is
 * immutable, so it cannot have become invalid since.
 */
export function parseSchemaDocument(input: unknown): CategorySchemaDocument {
  const parsed = schemaDocumentSchema.safeParse(input);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new CategorySchemaError(`This category schema cannot be published — ${problems}`);
  }
  return parsed.data;
}

/** Keys that must be encrypted at rest and masked everywhere they are shown. */
export function sensitiveKeys(document: CategorySchemaDocument): string[] {
  return document.fields.filter((field) => field.sensitive).map((field) => field.key);
}
