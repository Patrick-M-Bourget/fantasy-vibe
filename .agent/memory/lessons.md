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

## 2026-08-11 — "Top-K-largest-gaps" tiering doesn't scale, even with correct values

The z-score fix above was necessary but not sufficient. Once the real data
pipeline landed (797 real players, real VORP from real stats), re-ran the
same live-data check that caught the first bug: Tier 2 alone absorbed 758
of 797 players (95%). The z-scoring was correct -- the _shape_ of the
distribution is what broke "top 5 largest gaps" this time.

**Why:** any real ranking has a small elite cluster, a large gradually-
declining middle mass, and a thin tail. The biggest RAW gaps concentrate at
the extremes (stars separating from the pack; the worst players separating
from the deep-bench pack) almost by definition. "Top 5 gaps" spends its
entire boundary budget on those few extreme jumps, leaving nothing to
segment the huge middle -- which is exactly where a real drafter needs tier
boundaries most (e.g. "is there a real cliff between pick 24 and pick 30?").
This isn't a bug in gap-counting arithmetic; it's the wrong algorithm for
this shape of distribution, at any scale beyond a small hand-built fixture.

**Fix:** replaced gap-counting with 1D k-means (Lloyd's algorithm, up to 6
clusters) in `computeTierBoundaries`. k-means minimizes within-cluster
variance across the _whole_ distribution rather than chasing the single
largest jumps, so it naturally produces balanced, meaningful tiers whether
the input is 9 players or 797. Verified: tier sizes went from
`44 pinned to tier 1, 758 to tier 2, ...` (post-z-score-fix, pre-k-means) to
a sensible `44, 104, 173, 228, 222, 26` on the same real dataset.

**How to apply:** the durable regression test isn't "does this specific
fixture produce the right tiers" (that only proves the algorithm works on
one small case) -- it's "does a large, smoothly-varying distribution stay
balanced across tiers" (see `rankings.test.ts`'s "tiering stays balanced at
real scale" describe block: a uniform 60-player ADP sequence, asserting no
tier exceeds half the population). Any future change to tiering logic
should be checked against a large synthetic distribution, not just a
9-player hand-built fixture -- small fixtures can't expose this failure
mode at all, which is exactly how it slipped through the first fix.

## 2026-08-11 — flex + a conditional trailing element breaks column alignment

`PlayerRow` used `flex` with `shrink-0` fixed widths for position/team/bye
and `flex-1` for name, then conditionally rendered a trailing injury Badge
only when `injuryStatus` was non-null. Reported by the user with a
screenshot: team abbreviations landed at visibly different x-positions row
to row (DET/ATL/CIN/SF not lining up with LAR).

**Why:** `flex-1`'s "available space" is computed from the row's own
rendered width, and whether the trailing badge exists changes how many
children/how much content the row has -- in a flex row without an explicit
total width forcing it, this let the effective space each row's content
competed for vary slightly per row, so team/bye (positioned after the
flexible name column) drifted. Fixed-width flex _children_ don't help if
the _row itself_ isn't width-anchored consistently across instances.

**Fix:** switched to CSS grid with one shared column-template string
(`grid-cols-[...]`) applied identically to both `PlayerRow` and a new
`PlayerRowHeader` -- grid track sizes are defined by the template, not by
sibling content, so this is structurally guaranteed rather than
incidentally close. Also made the STATUS column always exist (empty when
healthy) rather than conditionally rendered, removing the actual variable
element instead of just working around it.

**How to apply:** any repeated-row UI where a trailing (or any) cell is
conditionally rendered needs either CSS grid (not flex) with a shared
template, or every cell always rendered (empty when absent) so the
DOM shape never changes row to row. This will matter again for Phase 3's
pick-log rows and any other tabular-looking list in this app.

## 2026-08-11 — `main`'s `overflow-auto` never engaged; sticky silently did nothing

Added a sticky column header (`top-0`) to the player board. It didn't
stick at all -- scrolling just moved it away with everything else.
`getBoundingClientRect()` before/after showed the header hadn't moved, and
`main.scrollTop` stayed `0` even after a real scroll, which was the actual
clue: the browser was scrolling `body`, not `main`.

**Why:** shadcn's `SidebarProvider` wraps everything in a `min-h-svh` div
(deliberately: **min**-height, allowed to grow taller than the viewport so
the whole page scrolls by default). Nothing in this app overrode that, so
`main`'s `flex-1 overflow-auto` had no _bounded_ height to actually
constrain -- it just grew to fit its content like everything else, and the
document itself grew past the viewport instead. `overflow-auto` on an
unbounded-height element is a no-op: there's never anything to scroll
internally because the element is always exactly as tall as its content.

**Fix:** `<SidebarProvider className="h-svh">` in `AppShell.tsx` --
`cn()`/tailwind-merge resolves the conflicting height utility in favor of
the later `className` arg, so this overrides shadcn's default without
hand-editing the vendor `sidebar.tsx`. Verified via `scrollHeight` vs
`clientHeight` on both `body` and `main` before/after, not just a visual
screenshot -- confirmed `body` stayed pinned to viewport height and `main`
became the actual bounded scroll container.

**How to apply:** any time a sticky/fixed element "does nothing," check
which element is actually scrolling (`el.scrollTop` after a real scroll,
not just a screenshot) before touching the sticky element's own CSS --
the bug is often three ancestors away. This app deliberately wants a fixed
sidebar + internally-scrolling main content area, which means something in
the ancestor chain must have a _bounded_ (not min-) height; `h-svh` here is
that anchor for the whole layout.

## 2026-08-11 — A scroll container's own padding leaves a gap above `sticky top-0`

Wrapped `PlayerBoard`'s search input + position tabs + column header in one
`sticky top-0` container (fixing a different bug -- two independently-sticky
siblings overlapping). Reported by the user with a screenshot: a sliver of
whatever tier row had scrolled past was still visible in a gap above the
sticky bar, on every page that renders it.

**Why:** `AppShell.tsx`'s `main` (`overflow-auto p-6`) is the actual
scrolling element, and a sticky descendant's `top: 0` is resolved against
_that ancestor's own padding edge_, not the viewport or the sticky element's
immediate parent. With padding on `main` itself, `top: 0` means "stick 24px
below the true scrollport top" -- and that 24px band is still inside the
scrollport (padding doesn't clip), so scrolled-past content remains visible
there, uncovered by the sticky element sitting below it. This has nothing to
do with what's directly above the sticky element in the DOM (a heading on
Cheat Sheet, a filter row on Live Draft) -- it's the same fixed-size gap on
every page, because it comes from the scroll container, not page content.

**Fix:** move the padding off `main` onto a plain (non-scrolling,
non-sticky) `<div className="p-6">` wrapping `{children}` inside it, so
`main`'s own padding edge is zero. `top: 0` then means the true top of the
scrollport, no gap, no dead zone -- fixed once, structurally, for every
sticky element in the app rather than per-component. A tempting alternative
(negative-margin the sticky element up into the ancestor's padding) only
works when that element is flush against the padded edge with nothing else
above it in flow, which isn't true on either page that uses `PlayerBoard` --
would have needed to special-case per usage instead of fixing it once.

**How to apply:** any time a `sticky top-0` (or `bottom-0`) element lives
inside an `overflow-auto`/`overflow-scroll` ancestor, check whether padding
is on the scrolling element itself, not just on some intermediate wrapper --
if it is, that's where the offset is coming from, and the fix belongs on the
scroll container, not on the sticky element or its immediate parent. This
will matter again for Phase 3's Mock Draft board (same `PlayerBoard`) and
any new sticky UI added later; it's already fixed at the `AppShell` level so
nothing new should need to think about it.

## 2026-08-11 — "did this prop change since last render" breaks across a remount

`useLiveDraftState` synced `DraftState.pickSlot` to `DraftConfig.pickSlot`
by tracking a separate `syncedPickSlot` state, initialized from the
_current_ `config.pickSlot` on mount, and re-syncing only when
`config.pickSlot !== syncedPickSlot`. Reported directly by the user:
changing pick slot in Config didn't reflect in Live Draft.

**Why:** Config and Live Draft are different routes -- this hook fully
unmounts while the user is on `/config`. On remount, `syncedPickSlot`
re-initializes to match whatever `config.pickSlot` _currently_ is, so the
comparison trivially reads "unchanged" from the very first render, even
though the _loaded_ `DraftState.pickSlot` (read from localStorage, seeded
by some earlier, possibly stale, empty session) disagrees with it. A "did
the prop change" check that resets its own baseline on every mount can
never detect staleness that predates the mount -- it isn't wrong given
what it can see, it just structurally cannot see the thing that matters.

**Fix:** compare the two pieces of state that actually need to agree
directly (`state.pickSlot !== config.pickSlot`) every render, rather than
tracking whether the prop changed via a separate variable. Guarded by
`state.picks.length === 0` to preserve FR2.5's intent (never reattribute
an in-progress draft). Verified with a `renderHook` regression test that
reproduces the exact sequence (persist an empty state at one pickSlot,
mount fresh with a different config pickSlot) -- confirmed it fails
against the old logic first, before relying on the fix passing it.

**How to apply:** this exact pattern (sync a piece of persisted/derived
state to a config value, only while some "not started yet" condition
holds) will come up again in Phase 3's `mockDraftState` for the same
per-run pick-slot override. Compare current values directly; don't track
"did the source change" via a baseline that gets reset on remount. More
generally: any "sync on change" check whose own baseline is seeded from
the _current_ value of the thing it's watching cannot detect staleness
that already existed before the component (re)mounted -- look for this
whenever a sync bug only reproduces after a navigation/remount, not while
staying on one page.

## 2026-08-11 — Sticky grid sidebar needs `align-self: start`, NOT stretch (correction)

Made `LiveDraftBoard`'s right sidebar (`RosterPanel` + `RecommendationPanel`)
`sticky top-0` so it'd stay visible while scrolling a long player board.
Reasoned my way (wrongly) into believing the sidebar needed to stay
STRETCHED to the full grid row height (the default `align-items: stretch`,
matching `PlayerBoard`'s much-taller height) for `sticky` to have "room" to
stay pinned -- wrote that up as a lesson and shipped it. The user reported
it back: it wasn't sticking at all, just scrolling away normally with the
rest of the page after a short distance. That original lesson entry was
backwards; this replaces it.

**Why:** when `align-items: stretch` makes the sidebar's own box exactly as
tall as the row (thousands of px, matching `PlayerBoard`), `position:
sticky` is now being asked to stick a box that's _already_ that tall --
across real browser implementations this reliably behaves as "nothing left
to stick" and the element just scrolls with the page, not as the
theoretically-clean "the tall box stays pinned at the top with its content
anchored inside it" behavior I'd reasoned through on paper. This exact
"stretch defeats sticky in a CSS grid" gotcha is widely documented as the
standard failure mode for this pattern -- I should have looked for the
established recipe before re-deriving it from spec text.

**Fix:** `self-start` (Tailwind's `align-self: start`) on the sticky
sidebar, keeping it at its own natural short height instead of stretching.
This is the standard, well-tested "sticky sidebar next to taller content in
CSS grid" recipe (widely documented, e.g. CSS-Tricks-style sticky-sidebar
articles) -- not something I should have needed to re-derive from spec
theory in the first place.

**How to apply:** any sticky element inside a CSS grid (or flex) row that's
shorter than its siblings needs `align-self: start` (or `self-start` in
Tailwind), not the default stretch -- this will come up again for Phase
3's Mock Draft board (same 2-column layout). More generally: for
well-known CSS layout patterns like this, check for the established recipe
first rather than re-deriving behavior from spec text alone -- real
browser behavior around grid + sticky + alignment has enough
implementation-specific nuance that "reasoned it through and it should
work" isn't a substitute for either testing it live or using the pattern
the community has already verified. This is also why this got shipped
wrong the first time: no live browser/visual check was possible in this
session when the fix was made, only static code review -- treat any
non-trivial layout change built without one as unverified until the user
(or a real render) confirms it.

## 2026-08-11 — `.claude/worktrees/` isn't gitignored, so a concurrent worktree gets scanned recursively

Dispatched a review agent with `isolation: "worktree"` while finishing
Phase 3. Its worktree lands at `.claude/worktrees/<name>/` -- physically
_inside_ this repo's directory tree. Running `npx eslint .` or
`npx vitest run` from the main checkout while that worktree existed
started throwing `Parsing error: No tsconfigRootDir was set, and multiple
candidate TSConfigRootDirs are present` (eslint saw two `tsconfig.json`
files -- this repo's and the worktree's own full copy of it -- and
couldn't pick one), and vitest's test count jumped (it picked up the
worktree's duplicate copies of every `*.test.ts` file that existed at the
time the worktree branched, running each test twice).

**Why:** neither `.gitignore` nor `eslint.config.js`'s `ignores` nor
`vite.config.ts`'s `test.exclude` had ever needed to account for
`.claude/` before -- this repo had never run a `isolation: "worktree"`
agent while also running its own verification commands from the main
checkout. Both tools default to scanning everything under the working
directory except what's explicitly excluded, so a worktree nested inside
the repo is just... more source files to them, indistinguishable from
real ones.

**Fix:** added `.claude/worktrees` to `.gitignore`, `.claude/**` to
`eslint.config.js`'s `ignores`, and `.claude/**` to `vite.config.ts`'s
`test.exclude` (spread over `configDefaults.exclude` so the normal
`node_modules`/`dist`/etc. exclusions aren't lost). All three needed the
fix independently -- gitignore alone doesn't stop eslint or vitest from
scanning a directory; each tool has its own ignore mechanism.

**How to apply:** this is a one-time repo-level fix, already shipped --
nothing to do differently going forward, this note just explains why
`tsc`/`eslint`/`vitest` might have looked broken if you're reading this
while investigating a similar-looking failure in an OLDER commit, or in a
repo that hasn't picked up this fix yet. If a fresh project ever shows
"multiple candidate TSConfigRootDirs" or a suspiciously-doubled test count
while a background agent is running, check for an unexcluded
`.claude/worktrees/` before assuming the code itself is broken.

## 2026-08-11 — Checking aggregate roster _size_ isn't the same as checking per-slot _fill_

Wrote an end-to-end mock-draft stress test asserting every bot's final
roster had the right total player count (`teamCount × totalRosterSize`).
All green, 7/7 configs. A second, independent review pass then ran a
similar-looking stress test that additionally checked each named/FLEX
slot's _individual_ fill via `bucketRoster` -- and immediately found bots
finishing entire drafts with an empty DST or K slot, silently compensated
for by extra bench-eligible skill players. The total count was always
correct; which _bucket_ those players landed in wasn't.

**Why:** `simulator.ts`'s candidate pool for a bot pick was `bestAtNeed`
(genuinely position-aware) plus `bestValue` and next-best-available padding
(both position-_blind_ -- just "highest `valueScore` still on the board").
In an ~800-player pool, the single highest-ranked undrafted player is
essentially never a DST/K, so those three candidates (60% of the weighted-
random draw) were functionally always skill players. A bot could easily
roll one of those in its second-to-last round instead of its last open
DST/K need, and by the final round the DST/K slot for that team would just
... stay empty forever, with a redundant 3rd bench WR standing in for the
missing count. Checking `picks.length` (or any roster-wide total) can't see
this at all -- the number is right, the _distribution_ is wrong.

**Fix:** `openRequiredSlots()` in `simulator.ts` -- once a bot's remaining
pick count drops to (or below) its remaining required named/FLEX slot
count, there's no slack left for a value/luxury pick, so the candidate pool
collapses to `[bestAtNeed]` only for that pick. Reuses `bucketRoster`
(`RosterPanel`) rather than re-deriving the same greedy-fill logic a third
time.

**How to apply:** whenever testing "does a simulated/generated allocation
process respect a structured capacity constraint" (roster slots, seating
charts, bin-packing, anything with named buckets and a total), asserting
the _total_ count matches is necessary but nowhere near sufficient -- it
can't distinguish a correct allocation from one that's merely
count-compensated in the wrong bucket. Assert per-bucket fill against
capacity, every bucket, every simulated run. This will matter again for
any future roster-construction logic (trades, keeper drafts, etc.) built
on top of `rosterSlots`.
