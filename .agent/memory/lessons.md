# Lessons — fantasy-vibe

Durable patterns learned the hard way. Append here at `end session` when
something non-obvious cost real time to figure out.

## 2026-08-10 — Tailwind v4 tree-shakes interpolated class names

Wrote `LibraryView`'s tier-badge preview with
`style={{ backgroundColor: `var(--color-tier-${tier})` }}`. Looked correct,
typechecked, but rendered as fully transparent for every tier — `getComputedStyle`
confirmed `--color-tier-1` didn't exist as a runtime CSS custom property at
all, even though it was correctly defined in `@theme` in `index.css`.

**Why:** Tailwind v4's content scanner only keeps `@theme` variables that a
_literal_ class string somewhere in scanned source actually references. A
template-literal-interpolated class/var name never matches the scanner, so
the variable gets tree-shaken along with the (never-generated) utility class.

**Fix:** write out each literal class (`bg-tier-1`, `bg-tier-2`, ... `bg-tier-6`)
explicitly — a lookup table or switch statement, never a template literal, for
any Tailwind class name (or `var(--...)` reference standing in for one).

**How to apply:** this will come up again in Phase 1's real `TierBadge`
component and any other place that maps a small enum (position, scoring type)
to a Tailwind color class.

## 2026-08-10 — font-family and font-weight share the `font-*` utility prefix

Tailwind v4's `--font-<name>` (family) and `--font-weight-<name>` (weight)
theme namespaces both generate a utility class literally named `font-<name>`.
Defining both `--font-display-lg` (family) and `--font-weight-display-lg`
(weight) meant only one `.font-display-lg` rule could exist — verified via a
throwaway Tailwind CLI build that only the family rule was emitted, and the
weight token silently had no corresponding class at all.

**Fix:** this repo defines **one shared `--font-sans`** or the font family
(used via the standard `font-sans` utility everywhere) and per-role
`--font-weight-*` tokens only. There is no per-role `--font-<role>` family
token, so `font-display-lg` etc. as a class unambiguously means weight.

**How to apply:** if `DESIGN.md`'s typography section ever needs a genuinely
different font family per role (not just size/weight/leading), don't reuse
the role name as the family-token suffix — pick a distinct family-token name
(e.g. `--font-mono` alongside `--font-sans`) so the two namespaces never
collide on the same generated class name.

## 2026-08-10 — Blending RANK positions breaks gap-based tiering

`rankings.ts`'s original blend averaged `vorpRank`/`adpRank` (ordinal
positions: 1, 2, 3, ...) into `blendedRank`, then tiered on gaps between
consecutive `valueScore`s. Unit tests passed (the hand-built 9-player fixture
happened to have some fractional variation from mixing ADP-only and blended
ranks). Real data broke it immediately: pulled a real top-50-ADP preview
dataset (no VORP, pure ADP-only fallback for every player) to unblock manual
testing while `refresh-data.ts` was still mid-build, and got Tier 1-5 with
exactly one player each and Tier 6 with the other 45.

**Why:** with no VORP at all, `blendedRank = adpRank` exactly, and `adpRank`
is just sorted-position (1, 2, 3, ..., 50) — every consecutive gap is
_exactly_ 1.0 by construction, regardless of whether the real underlying ADP
values were 1.5 apart or 15 apart. "Top 5 largest gaps" on an all-tied
distribution degenerates to an arbitrary stable-sort tie-break (first 5 array
positions), not a real cliff detector. The same failure mode was silently
possible even in the mixed VORP+ADP case — rank-averaging just happened to
produce enough incidental fractional variation in the small test fixture to
mask it.

**Fix:** blend z-scores of the actual underlying values (`vorp` points,
raw ADP number — inverted since lower is better), not rank positions.
`zScoreMap()` in rankings.ts. Real value magnitudes preserve real relative
spacing; ranks by definition don't. Verified against the real preview data:
tier sizes went from `1,1,1,1,1,45` to `8,14,10,8,7,3`.

**How to apply:** any time a ranking/tiering algorithm needs to combine two
heterogeneous metrics into one score, blend standardized _values_
(z-scores or similar), never _rank positions_ — rank differences are always
uniform by construction and throw away exactly the magnitude information
gap-detection depends on. Test fixtures for this kind of algorithm should
include a real, obviously-large deliberate cliff sized many multiples of the
surrounding gaps (not a 1.5x-vs-1.0x margin) so the assertion isn't
coincidentally passing due to fixture-specific floating-point luck — see the
rewritten fixture in `rankings.test.ts` for the pattern.
