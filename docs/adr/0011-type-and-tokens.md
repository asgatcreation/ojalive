# ADR-0011: Self-hosted type, and colour through a semantic token layer

**Status:** accepted
**Date:** 2026-12-06
**Milestone:** 7 (the public site)

## Context

The first cut of the visual direction had no typefaces at all. `globals.css`
declared `--font-display: var(--font-display), …`, a variable defined in terms
of itself, so every heading quietly fell back to the system sans. The site had
no voice, and the bug was invisible because the fallback is a perfectly
respectable font.

It also had no site chrome. The three screens were shown as fragments inside
cards, which is not a direction: a header, a nav and a search box are most of
what a visitor sees before they look at a single lot.

Two decisions had to be made properly rather than by default.

## Decision

**1. Two typefaces, both self-hosted from `apps/web/public/fonts`.**

- **Fraunces**, a variable serif, for headlines and the wordmark. An auction
  house is an old institution and should sound like one. A serif separates this
  site from every other Nigerian marketplace, which are uniformly geometric
  sans.
- **Inter**, variable, for everything else — and for **every figure**, with
  `font-variant-numeric: tabular-nums`. A price and a countdown change while
  you are looking at them, and a proportional figure set shifts the layout once
  a second for the whole of a closing lot.

Self-hosted, not `next/font/google`, for two reasons: a build must not depend on
a third-party server being up, and a bidder in Lagos should not wait on a second
origin. Two subsets each, with `unicode-range`, so a phone downloads only what it
needs. `latin-ext` is not optional: the naira sign is U+20A6 and the à in "Ojà"
is U+00E0, and without it the price on every lot page would change font
mid-number.

**2. Colour only ever through the semantic layer.**

The `@theme` block holds the raw palette. Everything components touch is
semantic — `--accent`, `--live`, `--urgent`, `--surface-sunken` — which is why
dark mode is a dozen re-assignments rather than a `dark:` class on every
element, and why the accent can flip from green to gold in the dark without a
component knowing.

**3. The screens are shown whole.** `SiteHeader`, `SiteFooter` and `Wordmark`
are real components that the real pages will wear, and the design page renders
them.

## Alternatives

- **A second sans instead of a serif.** Safer and more forgettable. The point of
  a portfolio build is to be looked at.
- **`next/font/google`.** Less code, but it fetches at build time, which makes
  CI depend on a network call for a deterministic artefact. Against the
  stability rules.
- **One variable font for everything.** Cheaper by one request; loses the
  distinction between the voice and the figures, which is the whole idea.

## Consequences

- Four woff2 files (~260 KB in total, far less over the wire per visitor) live
  in the repository under the SIL Open Font License; `public/fonts/README.md`
  records the licence and the source.
- A new figure anywhere on the site must carry `.oja-numeric`, or it will drift.
- A new colour must be added to the semantic layer in both themes, not used
  from the palette directly. There is no lint rule for this yet; it is a review
  habit.
