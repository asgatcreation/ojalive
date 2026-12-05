# 0010 — Category schemas are data, not code

**Status:** Accepted · 6 December 2026

## Context

Ojà Live sells vehicles, phones, computers, generators, jewellery, art and
whatever a government agency decides to dispose of next. Each of those needs
different fields on the submission form, a different specification table on the
lot page, different filters on the category page, and different auction terms —
a car's increments are not a phone's.

The ordinary way to build this is a module per category: a `VehicleLot` type, a
vehicle form component, a vehicle filter bar. That works until the day somebody
wants to auction industrial sewing machines, and then it needs a developer, a
pull request and a deploy to sell a sewing machine.

## Decision

**A category's attribute schema and its auction rules are data.** They live in
`category_schema_versions.fields` and `category_rules.rules` as JSONB, they are
written by staff in the admin console, and nothing in the codebase names a
category.

From one schema document, `packages/categories` generates:

| Generated               | Function                      | Used by                      |
| ----------------------- | ----------------------------- | ---------------------------- |
| the attribute validator | `compileAttributeValidator`   | submission, the API boundary |
| the seller's form       | `formModel`                   | the web app (milestone 7)    |
| the lot page spec table | `specTable`                   | the web app                  |
| the card summary        | `cardSummary`                 | listings                     |
| the category's filters  | `filterModel`, `parseFilters` | the category page            |
| the engine's lot rules  | `toLotRules`                  | the bid engine               |
| the money terms         | `toCommercialTerms`           | settlement (milestone 8)     |

Three rules make this safe rather than merely flexible:

1. **A schema document is validated once, hard, at publication.** A meta-schema
   (`parseSchemaDocument`) checks keys, groups, filter styles, option lists and
   bounds, and lists every problem at once. A bad document does not spoil one
   request — it would break every lot in the category — so it never reaches the
   database.
2. **A published version is immutable.** Changing a category's fields publishes
   version _n+1_ and retires _n_, in one transaction. Every lot keeps the
   `schema_version_id` it was created under and goes on being validated and
   rendered against that one. This is expand-then-contract applied to schemas
   that users define.
3. **Unknown attribute keys are refused.** The compiled validator is a
   `z.strictObject`, so a lot cannot carry a field its version does not declare.
   Adding a field means publishing a version, which is exactly the discipline we
   want; without it a typo in a form becomes a permanent column of junk.

Rules are **frozen onto a lot** when it is scheduled (`freezeRulesOntoLot`) and
never read live. An auction's terms must not move under the bidders.

## Why

- A new category is a Tuesday afternoon in the admin console, not a release.
- One code path means one set of bugs. The validator the server trusts is the
  same object the form was drawn from, so the two cannot drift.
- Versioning the schema rather than editing it means a lot from last month still
  renders, still validates, and still means what it meant.

## Alternatives considered

- **A module per category.** Type-safe and obvious, and the reason the project
  would need a developer to sell a sewing machine. Rejected.
- **A free-form JSON blob with no schema.** Maximum flexibility, no validation,
  no filters, no form. Every lot page becomes a key-value dump. Rejected.
- **Generating TypeScript types from the schema at build time.** Would give
  compile-time safety, but only for categories that existed at build time —
  which defeats the point.

## Consequences

- **Staff-written regular expressions run on our server.** That is a
  denial-of-service surface. Patterns are capped at 200 characters, must
  compile, are refused if they contain nested quantifiers (`(a+)+`), and text is
  length-capped **before** the pattern runs, so backtracking is bounded even for
  a pattern that gets through. Tested.
- **Attribute queries are JSONB queries.** A GIN index on `lots.attributes`
  serves the containment forms (`@>`); numeric and date comparisons cannot use
  it and are guarded by `jsonb_typeof`, so one lot with a string where a number
  belongs cannot fail the whole query. Also tested.
- **Filter queries use `..` as the range separator**, not `-`: an ISO date is
  full of hyphens, and a hyphen would silently break every date filter on the
  site.
- **No compile-time type for a lot's attributes.** They are
  `Record<string, unknown>` until the validator has run. The validator is the
  boundary; past it, use the parsed result.
- **Percentages become basis points and amounts become `bigint` kobo at this
  boundary**, because the admin console speaks in decimals and the money code
  must not.
- Staff can publish a schema that is valid but silly. Validation catches what is
  _wrong_, not what is _unwise_; the admin console in milestone 9 should preview
  the generated form before publishing.
