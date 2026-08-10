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
