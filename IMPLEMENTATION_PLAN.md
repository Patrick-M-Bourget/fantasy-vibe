# fantasy-vibe — Implementation Plan

See `PRD.md` for context, goals, non-goals, data sources, and UI layouts.

## Phase 0 — Project Setup & Design System — done

- Vite + React 19 + TypeScript strict, npm, `.nvmrc`, ESLint + Prettier, Vitest, GitHub remote `Patrick-M-Bourget/fantasy-vibe`
- Tailwind v4 + shadcn/ui (Radix base, Nova preset), dark-only theme (see `DESIGN.md`)
- `AppShell` (persistent sidebar: Cheat Sheet / Live Draft / Mock Draft / Config), `LibraryView` (dev-only gallery at `/components`)
- `CLAUDE.md` + `.agent/` harness, `PRD.md` + `IMPLEMENTATION_PLAN.md` in-repo

Two real Tailwind v4 gotchas were hit and fixed building this phase — see `.agent/memory/lessons.md` before touching any dynamic class name or adding a new typography role.

## Phase 1 — Foundation + Cheat Sheet — done

**FR1.1 — Initial configuration screen** (`DraftConfigForm`, built from shadcn `card`/`select`/`input`/`label`/`button`)

- Number of teams (8–14), your pick slot (1..N), scoring type (Standard / Half-PPR / PPR)
- Collapsed advanced section: roster construction, defaulting to 1 QB/2 RB/2 WR/1 TE/1 FLEX/1 DST/1 K, 6 bench
- Shared config object shape reused unchanged by Phases 2 and 3

**FR1.2 — Data layer**

- `scripts/refresh-data.ts` fetches, joins, and aggregates — it does not just download and dump:
  1. Fetch the DynastyProcess ID crosswalk, FFC ADP (all three scoring types **× all four supported team-count buckets — 8/10/12/14, verified live, snapping any configured count outside that set to its nearest bucket** — 12 fetches total, sequential/paced, not concurrent), and nflverse weekly stats + schedules.
  2. Join Sleeper↔nflverse via the crosswalk's `sleeper_id`/`gsis_id`; join FFC ADP by normalized name+position+team (with a small manual override file, `src/data/id-overrides.json`, for known mismatches found during testing).
  3. **Aggregate weekly stats down to per-season, per-game-average stat totals** before writing JSON — not raw weekly rows. Two reasons: (a) shipping 17-weeks × 2-seasons × ~600 players of raw rows to a static browser bundle is unnecessarily heavy for a client-only app, and (b) points-per-game is _already_ games-missed-adjusted, which resolves what "games played adjustment" means without extra logic.
  4. Derive bye weeks from the schedule data, keyed to each player's current team.
  5. Filter to the fantasy-relevant player universe — see "Player universe boundary" below. This replaces an earlier vaguer "active roster" filter that let ~2,300 long-retired players through (Sleeper's own `active`/`status` fields don't reliably flag them retired).
  6. Log a summary on every run: players matched per source, unmatched ADP entries, unmatched crosswalk entries — so a broken join is visible immediately, not discovered mid-draft.
  7. Season is derived at runtime from Sleeper's `state/nfl` endpoint, never hardcoded — this is what actually makes the tool "reusable every season" rather than needing a code change each year.
- `src/lib/sleeper.ts`: fetches the player DB **once per 24h (or on manual refresh)** — matching Sleeper's own documented policy — immediately filters to the fantasy-relevant set + the 4 fields actually used, and caches that filtered result in `localStorage` (`sleeperPlayerCache`) with a `fetchedAt` timestamp. Used to enrich the static snapshot with current team/injury-status at runtime (not bye week). Season/week state (`state/nfl`) is a tiny endpoint fetched live with no caching concern.

**Player universe boundary** (decided explicitly, not left as an ad-hoc filter):

1. **Position**: one of QB/RB/WR/TE/DST/K. Everything else (OL/DL/LB/DB, other sports, etc.) is dropped at the Sleeper-universe-selection step.
2. **Relevance**: keep a player if `seasonStats.length > 0` (real production in the lookback window), `adp[bucket][format]` is non-null for **at least one** of the 12 team-count/scoring-format combinations, **or Sleeper currently lists them on their team's real depth chart** (`depth_chart_order` non-null -- added in Phase 3.11 after this "keeps every rookie via ADP" claim turned out false at scale, see that phase entry). Drop otherwise — this is what actually removes the retired-player noise (no current-season stats, not in anyone's current ADP, not on a depth chart), while keeping every real deep-sleeper-with-production case (stats but no current ADP, ranked via `rankings.ts`'s VORP-only fallback) and every rookie with either an ADP entry or a genuine roster spot.
3. **No separate Sleeper status/active filter.** One existence-based rule is easier to reason about than two overlapping, partially-redundant heuristics, and Sleeper's status fields were already shown unreliable for exactly this purpose.
4. **Stats lookback stays at 2 seasons, recency-weighted** (0.7 most-recent / 0.3 older, matching `scoring.ts`'s existing formula) — a checkpoint confirming the original design, not a change.

Expected result: shrinks the universe from ~3,237 (position-filtered only) to roughly ~950 (position + relevance filtered) — the real, rankable fantasy universe.

**FR1.3 — Ranking/tiering engine** (`src/lib/scoring.ts`, `src/lib/rankings.ts`)

- `scoring.ts` computes fantasy points per player from the aggregated per-season stats under the selected scoring format (Standard/Half/PPR) — one linear formula, applied client-side, not duplicated between the refresh script and the app
- `rankings.ts` converts points to **Value Over Replacement (VORP)** per position first — replacement-level baseline derived from roster construction × team count — **before** blending with ADP rank. Raw points aren't comparable across positions (a top QB scores far more than a top TE), but ADP already reflects positional scarcity implicitly, so blending raw points directly against ADP rank would double-count scarcity inconsistently. VORP fixes that.
- Rookies have no prior-season stats, so no computed VORP — the blend falls back to ADP alone for them rather than defaulting to zero (which would bury a first-round rookie at the bottom of the sheet, visibly wrong)
- Group into tiers via 1D k-means clustering on the VORP+ADP value-score distribution (up to 6 clusters), computed **overall** across positions since VORP is what makes the score cross-position-comparable in the first place. Originally built as gap-detection ("largest gaps" between consecutive scores); replaced after that approach broke down at real scale — see `.agent/memory/lessons.md`.

**FR1.4 — Cheat sheet view** (`CheatSheet` wrapping `PlayerBoard`, tier-grouped sections, built on shadcn `badge`/`tabs`/`separator`)

- Tier-grouped sections (not a flat table) — the tier boundary itself is the layout signal, not a cell value
- Position pills filter which players appear; tier grouping stays intact within the filtered set
- Recomputes on scoring-type change
- `PlayerRow`/`PlayerRowHeader` (built here, reused by every later phase) render columns POS/PLAYER/PPG/ADP/TEAM/BYE/STATUS via one shared CSS grid template — not flex, since flex + a conditionally-rendered STATUS badge let each row's layout drift independently (a real bug found post-launch; see `.agent/memory/lessons.md`). ADP (`Player.adpValue`, the raw draft-slot number) and PPG (`Player.pointsPerGame`) are the actual numbers `valueScore`/tier are computed from, surfaced for transparency; the STATUS column shows a bare status badge (OUT/IR/Doubtful) whenever Sleeper's live `injuryStatus` is non-null and is otherwise empty — one tag, not a card. (Phase 3.9 added an 8th column, PROJ, between PPG and ADP -- display-only, doesn't feed `valueScore`/tier the way ADP/PPG do. Phase 3.10 added NOTES, folded into the PLAYER cell itself (no track of its own) -- see its own phase entry.)
- **Name search + position filter, both in `PlayerBoard`** (shared by all three modes, not re-implemented per mode): a case-insensitive substring match against `player.name`, combined with the position tabs via AND (`filterPlayers`, unit-tested in `PlayerBoard.test.ts`). The search input, position tabs, and `PlayerRowHeader` all stick together as one block (`sticky top-0` on their shared wrapper, not on each independently — two independently-sticky siblings at the same offset would overlap instead of stacking) so the board stays filterable/scannable no matter how far down a long tier list you've scrolled

**FR1.5 — Data freshness controls** (Config screen)

- Display "Rankings data generated: [date]" from the `refresh-data` snapshot's `generatedAt` field
- Display "Player status synced: [date]" from `sleeperPlayerCache.fetchedAt`, with a "Refresh now" button that force-refetches Sleeper regardless of the 24h cache TTL

**FR1.6 — FFC attribution** — a small credit line ("ADP data via Fantasy Football Calculator", linked) in the app footer/about area. Required by FFC's free-use terms.

## Phase 2 — Live Draft Copilot — done

- **FR2.1** Manual pick tracking: search-and-mark any player as drafted by anyone (via `PlayerBoard`'s `onSelect`), works with any real-world draft platform. Marking appends a `DraftPick` to `DraftState.picks`.
- **FR2.2** Undo: a visible "undo last pick" action pops the most recent `DraftPick`. (Originally a discreet "reset" icon button next to it wiped every pick back to pick 1, destructively, with no way back. Phase 3.13 replaced that with named, multi-session support -- starting a new draft no longer costs you the old one -- see that phase entry.)
- **FR2.3** Two-column layout: `PlayerBoard` (available players, shrinks as picks are made) on the left; `RosterPanel` + `RecommendationPanel` stacked in a right sidebar. Inherits `PlayerRow`'s injury badge from FR1.4 automatically since it's the same shared component.
- **FR2.4** Recommendations: "best value available" and "best value at a position you still need" (using Phase 1's roster construction) — this valuation function is the single implementation Phase 3's AI opponents also call (see FR3.1), not a parallel one. (Phase 3.12 added optional personal preferences on top -- exclude QB/DST, a kicker round threshold -- applied only to your own panel, never to Phase 3's bots; see that phase entry.)
- **FR2.5** Persistence: auto-saves to `localStorage` on every change, restores on reload. `DraftConfig`'s team count/pick slot lock as soon as the active draft has picks. (Originally a single `liveDraftState` entry; Phase 3.13 replaced it with `liveDraftSessions`, a list of independently-resumable named drafts, migrating any pre-existing `liveDraftState` automatically -- see that phase entry.)

## Phase 2.5 — UI/UX Polish — done

A light global pass on chrome surfaces only -- no new components, no layout/spacing
changes, and explicitly not the player data grid (scanned under time pressure during
a live draft, where any of this would cost legibility rather than add polish). Full
rationale lives in `DESIGN.md`'s Colors and Motion sections; this entry just tracks
what shipped.

- **Glassmorphism:** `card`, `popover`, and `sidebar` tokens now carry alpha (0.72 /
  0.85 / 0.80 respectively) instead of a solid fill, paired with a `backdrop-filter:
blur(12px)` applied globally in `index.css` via `data-slot` targeting (`card`,
  `sidebar-inner`, `select-content`, `sheet-content`) -- not hand-edited into
  `components/ui/*.tsx`. `tooltip` was evaluated and excluded: it uses an inverted
  opaque `foreground` fill (a label, not a glass panel), so it was never a candidate.
- **Typography:** no change -- single Geist typeface stays, per explicit decision.
- **Motion:** documented as a two-speed system in `DESIGN.md` (150ms for row/badge/
  button hover, 200ms for popovers/dropdowns/sidebar open-close), using
  background/border escalation rather than shadows or `scale()` -- consistent with
  the existing "shadows barely register on a near-black page" elevation philosophy.
  Fixed one real gap this surfaced: `sidebar-menu-button` animated width/height/
  padding but not color, so nav-item hover snapped instead of fading.
- **Row hover (`PlayerRow`):** replaced the flat `hover:bg-accent` with a
  `transition-colors` fade plus a subtle always-reserved left border cue
  (`border-l-2 border-transparent` → `hover:border-primary`) so hovering never
  shifts row width. No scale/shadow on rows -- at real draft-board density (dozens to
  hundreds of rows) that would be noise, not feedback.

## Phase 2.6 — Live Draft feedback pass — done

A batch of real-usage feedback from running an actual draft with the tool, all
scoped to Live Draft (and, once built, Mock Draft -- everything here lives in the
shared `PlayerBoard`/`RecommendationPanel`, not a Live-Draft-only fork). The Cheat
Sheet's tier ordering/valueScore are untouched by any of this.

- **Sortable columns (`PlayerBoard`/`PlayerRow`):** POS/PLAYER/PPG/PROJ/ADP/TEAM/BYE are
  clickable headers (STATUS and NOTES have no natural order, so both are excluded); clicking toggles
  asc/desc, clicking a different column switches to it at that column's own sensible
  default direction (numeric "best first," text A-Z). Sorting applies **within each
  tier section**, not as a flat list -- tier membership/order from `rankings.ts` stays
  the primary signal; a column sort only reorders players inside each tier. Default:
  PPG descending. Nulls (`"--"`) always sort last regardless of direction. Pure
  `sortPlayers` comparator, unit-tested (`PlayerBoard.test.ts`).
- **Sticky roster/recommendations (`LiveDraftBoard`):** the right-column sidebar
  (`RosterPanel` + `RecommendationPanel`) is `sticky top-24 self-start`, so it stays
  visible while scrolling a long player board instead of scrolling away with it.
  `self-start` is required -- the default (stretched) grid-item height defeats
  `sticky` entirely (a box already as tall as the scroll range has nothing left to
  "stick" against); this shipped stretched first, was reported back as not sticking
  at all, and got corrected -- see `.agent/memory/lessons.md`. `top-24` (96px), not
  `top-0`, because the search/filter/column-header toolbar above it is _also_ sticky
  at the true page top now that it spans full width (`PlayerBoard` was split into
  `usePlayerBoard`/`PlayerBoardToolbar`/`PlayerBoardRows` specifically so Live Draft
  could render that toolbar full-width above the two-column grid instead of confined
  to the rows' own column) -- the sidebar needs to stick just below it, not behind
  it. 96px is the toolbar's approximate rendered height, not a measured/live value.
- **Pick straight from "Recommended" (`RecommendationPanel`):** each of the two lines
  (best value / best at need) now has its own "Pick" button, wired to the same
  `onSelect` callback `PlayerBoard` already uses -- no need to find the player in the
  table first. `RecommendationPanel` now takes a pre-computed `Recommendations`
  object (from `getRecommendations`) rather than computing it internally, so Live
  Draft calls that function exactly once and reuses the result for both this panel
  and the table row-highlighting below.
- **Round counter:** the "Pick X -- on the clock: Team Y" chip now leads with
  "Round Z" (`pickNumberToRound`, pure, unit-tested in `draftState.test.ts`).
- **Best-at-need position priority (`RecommendationPanel`):** DST/K never get a real
  VORP (no scoring formula or stat inputs for either exist yet -- `rankings.ts` falls
  back to 100% ADP z-score for them), which isn't discounted for position the way
  VORP discounts skill positions against a replacement baseline. That let a
  decent-ADP DST/K outrank a genuinely-needed skill player in `bestAtNeed`, even on
  pick 1 -- exactly the "DST recommended too early" / "kickers come first" feedback.
  Fixed at the recommendation layer, not by touching `rankings.ts`'s valueScore/tiers
  (deliberately -- see the option below): `bestAtNeed` now only considers DST/K once
  every skill-position starting slot (QB/RB/WR/TE/FLEX) is filled, never based on raw
  valueScore alone. Unit-tested in `RecommendationPanel.test.ts`. A fuller fix -- real
  DST/K stat inputs + scoring formulas in the data pipeline, so they get a genuine
  points-based VORP -- was considered and deferred as a bigger data-layer lift than
  this feedback pass called for; this heuristic matches how real drafters behave
  (K/DST are last-round fills regardless of raw value) at a fraction of the cost.
- **Highlight best-value/best-at-need rows (`PlayerBoard`/`PlayerRow`):** the same
  `Recommendations` object drives a persistent (not hover-only) highlight on the
  matching row(s) in the table -- amber left border + background tint + a small
  inline badge next to the player's name ("Best value" / "Best at need" / "Best
  value & need" when the same player is both). Pure `highlightLabelFor`, unit-tested.
  Live Draft only -- `recommendations` is an optional prop, undefined (no highlight)
  on the stateless Cheat Sheet.

## Phase 3 — Mock Draft Simulator — done

- **FR3.1** AI opponents (`src/lib/simulator.ts`) select using the **same** `getRecommendations` function `RecommendationPanel` uses (FR2.4) -- `pickCandidates` builds up to 4 candidates (bestAtNeed, bestValue, then next-best-available by `valueScore`, deduped), `chooseBotPick` picks one via weighted-random (`[0.4, 0.3, 0.2, 0.1]`, sliced + renormalized for shorter candidate lists) with an injectable `RandomFn` (defaults to `Math.random`, deterministic in tests). Since `bestAtNeed` already carries the skill-position-before-DST/K priority fix from Phase 2.6, bots inherit that for free -- no separate "don't draft a kicker in round 1" rule needed. No timer -- bot picks resolve instantly via a `useEffect` chain in `MockDraftSimulator.tsx` (one bot pick per effect run, re-triggering itself through the `state` dependency until it's your turn or the draft ends), not a manual loop or setTimeout.
- **FR3.2** Three states in `MockDraftSimulator.tsx`, per PRD.md's simpler single-column wireframe (no Live-Draft-style sidebar needed here, so it uses the combined `PlayerBoard` component directly rather than the split `usePlayerBoard`/`PlayerBoardToolbar`/`PlayerBoardRows` pieces Live Draft needs):
  - **Setup**: shared `DraftConfig`'s team count/scoring shown read-only (with a link to Config to change them); pick slot is the one per-run override, defaulting to `config.pickSlot` but never written back to it.
  - **In-progress**: an always-visible pick log (`1.03  (you)  -> CeeDee Lamb`, built from `state.picks`), plus -- only on your turn -- `PlayerBoard` and `RecommendationPanel` inline for you to pick from. Off your turn, only the log and your roster show; there's no separate "paused" visual state to build, since the board/recommendations simply aren't rendered until `isYourTurn`.
  - **Finished**: your full `RosterPanel`, plus a round-by-round table for every team built directly from `state.picks` (never a parallel data structure) -- rows are rounds, columns are team slots, `overflow-x-auto` for team counts wide enough to need it.
- **FR3.3** `src/lib/mockDraftState.ts` -- its own `mockDraftState` localStorage key, fully independent of Live Draft's `liveDraftSessions`. Deliberately simpler than `useLiveDraftSessions`: `state` is `null` until an explicit `startRun(pickSlot)` call, never auto-synced from `DraftConfig.pickSlot` the way Live Draft's is -- Mock Draft's pick-slot is a genuine **per-run** choice (PRD.md: "practicing from slot 1 one run and slot 12 the next is the actual point of a mock simulator"). This sidesteps the remount-sync bug class documented in `.agent/memory/lessons.md` entirely, rather than needing to apply its fix: there's no continuous "keep two sources in sync" step to get wrong when the pick-slot is only ever set by one explicit user action. Draft ends when `isMockDraftComplete` (`picks.length >= teamCount × totalRosterSize(rosterSlots)`) -- reuses `addPick`/`isDraftPick` from `draftState.ts` rather than duplicating them.

Independently reviewed by a second agent pass: verified `tsc`/`eslint`/`vitest` clean, ran full end-to-end simulated mock drafts (8/12/14-team configs, multiple pick slots) against the real ranked player data outside of React to check for crashes, duplicate picks, non-termination, and DST/K being taken abnormally early by any bot roster. That pass caught a real bug the first stress test's checks were too coarse to see (aggregate roster _size_ was always correct; individual slot _fill_ wasn't): `pickCandidates`' `bestValue`/next-best-available candidates are position-blind, and in an ~800-player pool they're essentially never a DST/K, so a bot could spend its very last picks on redundant skill players and finish with an empty DST or K slot. Fixed with `openRequiredSlots` (reuses `bucketRoster` from `RosterPanel`) -- once a bot's remaining picks equal or are fewer than its remaining required named/FLEX slots, there's no slack left for a luxury pick, so the candidate pool collapses to `[bestAtNeed]` only; everywhere else the normal weighted-random behavior is untouched. Re-verified independently afterward: 60 full simulated drafts (20 each at 8/12/14-team) with per-slot fill checks (not just roster size) -- zero shortfalls.

**Known, accepted characteristic (not a bug):** bots still show a real tendency to bench-stack TE specifically during genuine "slack" rounds (roughly a fifth to a quarter of bot rosters end up with 4+ TE). This never leaves a required slot unfilled and is within the code's own documented intent (`CANDIDATE_WEIGHTS`' "mild bias... without making it a hard rule") rather than a correctness defect -- deliberately left as-is rather than inventing a new bench-diversity rule beyond what FR3.1-3.3 actually specifies. Worth revisiting if bot realism matters more than the current tolerance allows.

## Phase 3.5 — Cross-mode UX & responsive pass — done

A layout/consistency pass across Live Draft and Mock Draft, prompted by re-reading
both screens side by side rather than real-usage feedback like Phase 2.6 -- both
still hit the shared `PlayerBoard`/`RosterPanel`/`RecommendationPanel`, so nothing
here forks per-mode logic.

- **Live Draft pick log (`PickLog`, extracted to its own file):** Live Draft had no
  pick history at all -- "Undo last pick" removed the most recent entry with nothing
  on screen showing what that pick even was. `PickLog`/`PickLogEntry` (previously
  Mock-Draft-only, inline in `MockDraftSimulator.tsx`) moved to
  `src/components/draft/PickLog.tsx` and is now rendered in Live Draft's sticky
  sidebar too, below `RosterPanel`/`RecommendationPanel` -- same `max-h-96
  overflow-y-auto` bound as before, so it doesn't grow the sidebar past the
  viewport on a long draft.
- **Unified "on the clock" status (`DraftStatusPill`, new):** Live Draft showed this
  as plain muted text next to its `<h1>`; Mock Draft showed it as a bordered pill,
  but positioned next to its reset button, unrelated to its own `<h1>`. Both now
  render the same `DraftStatusPill` next to their page title. For Mock Draft this
  required lifting `useDraftConfig`/`useMockDraftState` from `MockDraftSimulator`
  up to `MockDraftPage` -- mirroring `LiveDraftPage`'s existing architecture, not
  just matching CSS -- so `MockDraftSimulator` now takes
  `{config, state, startRun, markDrafted, reset, complete, isYourTurn}` as props
  instead of calling those hooks itself, with exactly one mock-draft-state instance.
- **"Your turn" emphasis:** `(you)` in `DraftStatusPill` and in `PickLog`'s entries
  now renders in `primary` (amber) instead of the surrounding muted color --
  DESIGN.md reserves primary for actionable moments, and "it's your turn" is the one
  moment per pick the user actually needs to act on, so it earns the same accent as
  a button rather than blending into routine status text.
- **Mock Draft 2-column layout parity (`MockDraftSimulator`):** on your turn, Mock
  Draft previously stacked the full player board, then `RosterPanel`, then
  `RecommendationPanel` in one scrolling column -- the exact problem Live Draft's
  sticky sidebar (Phase 2.6) already solved, left unfixed on its sibling screen.
  `MockDraftSimulator` now uses the split
  `usePlayerBoard`/`PlayerBoardToolbar`/`PlayerBoardRows` pieces instead of the
  combined `PlayerBoard`, giving it the identical full-width sticky toolbar +
  two-column sticky-sidebar layout Live Draft has. Off your turn, `RosterPanel`
  alone stays single-column since there's no board to scroll past.
- **Mobile/tablet layout (`PlayerRow`/`PlayerBoard`):** confirmed with the user this
  tool is sometimes used on a phone or tablet at an in-person draft, not just a
  laptop. `PlayerRow`'s fixed-column grid (`ROW_GRID_COLUMNS`, 8 columns -- NOTES,
  added in Phase 3.10, rides inside the PLAYER cell rather than its own track) has
  no fluid reflow that stays legible under ~768px, so it --
  and `PlayerRowHeader`, which shares the same template -- now only renders at `md:`
  and up (this app's one existing breakpoint, from `use-mobile.ts`'s sidebar-collapse
  logic). Below `md`, `PlayerRow` renders a stacked card instead: position/name/
  highlight badge on one line, the injury badge floated right, PPG/PROJ/ADP/team/bye
  collapsed into one muted summary line, and NOTES (editable there too, full-width --
  see Phase 3.10) on its own final line. Losing `PlayerRowHeader` below `md` also
  loses its column-sort buttons, so
  `PlayerBoardToolbar` gained a mobile-only `Select` (built from `SORTABLE_COLUMNS`,
  moved out of `PlayerRow.tsx` so both files can use it) plus a direction-toggle
  icon button standing in for the same functionality.

Independently reviewed by a second agent pass (same process as Phase 3): re-verified
`tsc`/`eslint`/`vitest` clean and re-derived the prop-wiring, hook-correctness, and
responsive-breakpoint logic by hand rather than trusting the diff at face value --
this pass had no new business logic to stress-test the way Phase 3's simulator did,
so the review focus was correctness of composition/wiring, not algorithmic edge
cases.

## Phase 3.6 — Real DST/K scoring & recommendation timing fix — done

Prompted by real-usage feedback: DST was sometimes recommended before a real
skill-position need was actually gone, and DST/K recommendations had no
independent opinion of their own -- both traced back to the same root cause
(DST/K had zero computed stats since Phase 1, 100% ADP-driven), plus a
separate timing bug in exactly when DST/K become eligible at all.

- **Real DST/K historical scoring (`types.ts`, `scoring.ts`, `refresh-data.ts`):**
  DST/K previously had an empty `seasonStats` array by design and ranked via
  100% ADP, with no independent signal of their own. Researched real data
  availability first: nflverse's `stats_team_week_<year>.csv` release (same
  free, already-used host) carries real team-defense stats (sacks,
  interceptions, fumble recoveries, defensive/special-teams TDs, safeties)
  and its own kicking columns; the schedule file already pulled for bye
  weeks (`schedules/games.csv`) carries `home_score`/`away_score`, exactly
  what's needed for DST's points-allowed. Kicking stats turned out to be
  attributed **per-player** (keyed by `player_id`/gsis_id) in the same
  `stats_player_week` file skill positions already use, not per-team --
  found while researching, corrected before building rather than after.
  Added `DstSeasonStats`/`KickerSeasonStats` (`types.ts`), real point
  formulas (`scoring.ts`: sacks/INT/fumble-recovery/TD/safety points +
  points-allowed tier brackets for DST, distance-tiered FG + PAT for K, both
  standard-platform defaults), and a full aggregation pipeline
  (`refresh-data.ts`: a new `stats_team_week` fetch for DST, kicker rows
  folded into the existing player-week aggregation pass, `games.csv`'s
  scores joined by `game_id` for points-allowed). Found and fixed a
  pre-existing, unrelated bug as a side effect: nflverse uses "LA" for the
  Rams in both files it publishes, while Sleeper uses "LAR" -- this had
  silently broken bye weeks for every Rams player (Stafford, Adams, ...)
  since Phase 1, invisible until DST's own team-keyed join needed the same
  abbreviation to resolve correctly. Fixed with one alias map
  (`normalizeNflverseTeam`), applied to both bye weeks and DST stats.
- **DST/K deliberately excluded from VORP itself (`rankings.ts`):** the
  first attempt gave DST/K a real VORP on equal footing with skill
  positions, blended 50/50 with ADP the same way. A stress test (60 full
  simulated mock drafts against real data, reusing the same per-slot-fill
  methodology from Phase 3's independent review) caught bots drafting a
  defense as early as **round 2** -- not a code bug, a premise bug:
  year-over-year defensive/kicking stats are far less predictive than
  skill-position stats (a real, well-documented fantasy-analytics fact),
  so a defense that had one good season looked like a legitimately good
  pick when it isn't. Reverted: `valueScore`/`vorp`/tiering stay 100%
  ADP-only for DST/K (`STATS_ELIGIBLE_POSITIONS` is QB/RB/WR/TE only, as
  originally), matching real crowd behavior, which correctly discounts
  them regardless of raw quality. `Player.pointsPerGame` is still computed
  for DST/K (via `computePointsPerGame`'s dispatch) for the next item to use.
- **Recommendation timing fix (`RecommendationPanel.tsx`):** the actual bug
  a real draft surfaced. `bestAtNeed` previously allowed DST/K into
  contention the moment every **starting** skill slot was full -- but
  starting slots can fill many rounds before bench (handcuffs/upside
  stashes) does, so DST/K could get recommended 6+ rounds before real
  strategy's "wait until the final two rounds" rule. Added `benchIsFull`
  (bench must be full too, not just starting slots) -- mathematically
  equivalent to `simulator.ts`'s existing `openRequiredSlots`-based "no
  slack left" check (`picksRemaining <= requiredSlotsOpen` reduces to
  exactly "bench is full"), so this doesn't introduce a second,
  independently-drifting rule; bots inherit the same fix for free through
  the shared `getRecommendations` call. Once eligible, `bestAtLowPriorityNeed`
  now picks the best DST **or** K by real per-game production within
  whichever position ADP ranks first (matching real strategy's "DST before
  K" convention, which ADP already reflects) -- real stats break ties
  within a position; they don't override ADP's position ordering or
  compete cross-position the way skill-position VORP does.
- **Verification:** re-ran the same real-data stress test after the VORP
  revert -- 0 premature DST/K picks (down from 2355, some in round 2) across
  60 full mock drafts, 0 per-slot-fill failures. Unit tests added:
  `scoring.test.ts` (DST/K point formulas + recency-weighted PPG),
  `rankings.test.ts` (pointsPerGame computed but vorp stays null for DST/K;
  valueScore still ADP-only even with conflicting real-stats signals),
  `RecommendationPanel.test.ts` (the bench-fullness gate; the within-position
  real-stats tie-break; DST-before-K ordering holding even when K's real
  stats are better).

## Phase 3.7 — Roster-slot capacity enforcement — done

User report: previously able to draft more players to a position/bench than
the configured roster actually allowed, in both Live Draft and Mock Draft.
Traced to the actual cause: `addPick`/`markDrafted` unconditionally appended
a pick with no capacity check anywhere in the chain, and `bucketRoster`
(RosterPanel.tsx) was only ever a greedy *display* bucketer -- documented as
letting bench "exceed configured capacity ... still shown for visibility,"
never intended as an enforcement gate, but nothing else filled that role
either. Confirmed via a grep of `PRD.md`/`IMPLEMENTATION_PLAN.md` that this
was never a deliberate non-goal (unlike e.g. manual rank overrides) -- a
real gap, not a documented design choice.

- **`blockedPositions` (`RosterPanel.tsx`, new):** given a roster and a
  position, true iff the named slot, FLEX (if eligible), and bench are all
  simultaneously full for that position -- i.e. genuinely nowhere left for
  another player of that position to go. Reuses `bucketRoster`'s own bucket
  state rather than re-deriving placement logic a second time.
- **Enforcement point:** `handleSelect` in both `LiveDraftBoard.tsx` and
  `MockDraftSimulator.tsx` -- the sole path from a UI click to `markDrafted`
  for human-initiated picks (bots call `markDrafted` directly from
  `simulator.ts`, already capacity-safe since Phase 3.6's stress-test fix,
  so they don't need this gate). Live Draft blocks against whichever team
  the pick is currently attributed to (`pickingTeamSlot`, not always "you"
  -- FR2.1 lets you log any team's pick); Mock Draft blocks against your own
  roster, since you're the only one who ever picks through this UI.
- **Visible before you click, not just rejected after:** `PlayerRow` gained
  a `disabled` prop -- a blocked row shows a "Roster full" badge, dims, and
  drops its click/keyboard handlers entirely, rather than silently no-oping
  a click with no explanation. `RecommendationPanel`'s "Pick" buttons get
  the same treatment (disabled + relabeled) for the rare case a
  position-blind `bestValue` recommendation lands on an already-full
  position. Both wired through the same `blockedPositions` set the caller
  already computed once, not recomputed per row.
- **Unit-tested** (`RosterPanel.test.ts`): empty roster blocks nothing; a
  full named slot alone doesn't block (bench/FLEX can still absorb it);
  FLEX-eligible and non-FLEX-eligible positions both correctly require
  named+FLEX(if applicable)+bench all full before blocking; an untouched
  position never blocks just because a different one is full.

## Phase 3.8 — Recommendation engine v2 (cliff/timing/run awareness) — done

User question: is two static recommendations (`bestValue`/`bestAtNeed`) really the best a live draft assistant can do? Researched what established competitive tools (FantasyPros Draft Wizard, DraftSharks, DraftEdge) actually surface -- tier-cliff/value-cliff alerts and "steal vs ADP" framing are standard, validating the direction rather than just guessing. Confirmed usage context first: phone, in-person draft, seconds between picks -- biased hard toward terseness over a wall of new UI.

- **Depth-cliff detection (`positionCliffInfo`, `RecommendationPanel.tsx`):** per-position, not the Cheat Sheet's cross-position `Player.tier` (rankings.ts's tiers are k-means clusters mixing every position together for cross-position comparability -- exactly the wrong shape for "is RB *specifically* about to get worse"). Compares the gap after the current best-available player at a position against that position's own typical gap, self-normalizing so no hand-tuned absolute threshold is needed. **Caught two real problems via the same real-data stress-test discipline as Phase 3.6, both fixed before shipping:**
  1. Computing the mean gap across a position's *entire* remaining pool (~100-150 players) flagged literally every position as a cliff at the start of a fresh draft -- a long tail of near-identical replacement-level players drags the mean toward ~0, making almost any top-of-pool gap look "unusually large." Fixed by scoping the comparison to a fixed window of the best 20 remaining players at that position (`CLIFF_COMPARISON_WINDOW`), regardless of how deep the full pool goes.
  2. Treating any cliff flag as an absolute override made `bestAtNeed` skip the #2-overall-ranked player (an elite RB) in favor of a much lower-valueScore player, purely because that player's position (QB/TE) has a well-known cliff -- no real drafter passes on a top-2 player this early for that reason. Fixed by requiring the cliff's own size (in valueScore terms) to exceed the value cost of chasing it (`bestAtSkillNeed`) -- urgency only wins when it's cheap, not an unconditional trump card. Re-verified afterward: 0 pathological pick-1 divergences, max real value sacrifice ~0.6 valueScore points across 60 full simulated drafts (an elite dual-threat QB's real cliff outweighing a marginal RB gap at pick 3 -- a defensible real strategic trade-off, not a reach).
- **"Won't survive to your next pick" (`computeNextPickNumber`):** compares a recommended player's ADP against the actual snake-order pick number of your next turn (reuses `pickNumberToTeamSlot`, already in `draftState.ts` -- no new math). `turnContext`-gated (optional param on `getRecommendations`) so bots (`simulator.ts`, which calls with no `turnContext`) are unaffected -- this signal only means something for the human it's computed relative to.
- **Positional run detection (`detectPositionalRun`):** flags when >=3 of the last 6 picks share a position, from `state.picks` (already tracked). Draft-dynamics context independent of either recommended player, surfaced as its own line -- but only when a run is actually happening, so the panel stays exactly as compact as before otherwise.
- **UI, deliberately terse for the confirmed phone/in-person usage:** the two existing lines gained optional inline badges ("Cliff," "Won't last") rather than new full rows; the run alert is the only new *line*, and it's conditionally absent. `bestAtNeed`'s cliff-awareness applies to bots too (Mock Draft) since it needs nothing beyond what `bestAtNeed` already receives; the timing/run signals stay human-only by construction (`turnContext`-gated).
- **Verified**: 133/133 tests (new coverage in `RecommendationPanel.test.ts` for cliff-aware selection, both turn-timing signals, and run detection; `simulator.test.ts`'s pre-existing padding-order test fixed to give TE a normal-sized pool after the new cliff logic incidentally flagged its single-TE fixture as a cliff -- a test-realism fix, not a behavior workaround), plus two rounds of the same real-data stress-test methodology from Phase 3.6.

## Phase 3.9 — Season point projections (PROJ column) — done

User question: can the app pull points projected for the year from an API?
Investigated live via curl (this project's own "verified live" convention,
see PRD.md "Data sources"): none of the 4 existing sources project a
season total, but Sleeper has an undocumented `/projections/nfl/<year>`
endpoint that does -- confirmed real per-player season totals
(`pts_std`/`pts_half_ppr`/`pts_ppr`), joined directly by Sleeper's own
`player_id` (no crosswalk needed, unlike FFC's name-matching join), CORS-open,
~8.6MB. Explicitly scoped with the user first: new PROJ column alongside PPG,
**not** a PPG replacement and **not** wired into VORP/ranking -- PPG (a
recency-weighted historical average) stays the sole ranking input.

- **`refresh-data.ts` step 6/8 (`buildProjectedPoints`):** one request per
  refresh, mapped straight onto `StaticPlayerRecord.projectedPoints: {
  standard, half-ppr, ppr }` by `player_id`. Null for any player Sleeper's
  projections endpoint had no entry for (verified live: ~65% of the shipped
  842-player universe has a real projection -- deep bench/practice-squad
  players legitimately don't).
- **`rankings.ts`:** `Player.projectedPoints` picks `record.projectedPoints[config.scoringType]`
  at build time, same field-selection pattern as PPG's own scoring-type
  dependence -- but never touches `vorpById`/`valueScore`/tiering. Unit-tested
  directly: giving one player a projection doesn't move anyone's
  `valueScore`/`tier` at all.
- **`PlayerRow.tsx`/`PlayerBoard.tsx`:** PROJ added to the shared grid
  template (POS/PLAYER/PPG/**PROJ**/ADP/TEAM/BYE/STATUS, 8 columns now) and
  the sortable-column set, same null-last sort behavior as every other
  numeric column.
- **Verified**: `npm run refresh-data` run live end-to-end (real projections
  written, e.g. Josh Allen 361.5 PPR); 144/144 tests; confirmed in the
  running dev server that the new column doesn't reintroduce the Live
  Draft header-alignment bug from Phase 2.5's fix.

## Phase 3.10 — Per-player notes (NOTES column) — done

User request: un-defers a Non-goal PRD.md had explicitly listed ("Manual
rank overrides... notes. Algorithm's output is final for v1") -- flagged to
the user first, then proceeded once acknowledged. Scoped via clarifying
questions: editable identically in all three modes (not Cheat-Sheet-only);
a dedicated grid column, not a second line under the player name; short
single-line text, not a rich multi-line editor; and shown only on the
tiered player board (Cheat Sheet/Live Draft/Mock Draft's available-players
list) -- not RosterPanel, PickLog, or the draft-complete summary grids.

- **`playerNotes.ts` (new):** `usePlayerNotes()`, same persistence pattern
  as `draftConfig.ts` -- one shared `localStorage.playerNotes` map
  (`Record<sleeperPlayerId, string>`), deliberately NOT part of
  `Player`/`StaticPlayerRecord` (a note is pure annotation, unrelated to
  ranking) and deliberately NOT draft-scoped (resetting/completing a
  live/mock draft never touches it -- a note is about the real player, not
  one draft run). Called independently by Cheat Sheet, Live Draft, and Mock
  Draft, same as each already independently calls `buildRankings`/
  `getSleeperPlayerCache` -- localStorage itself is the single source of
  truth, so three hook instances reading/writing the same key stay
  consistent without a shared React ancestor.
- **`PlayerRow.tsx` (`NotesCell`, new):** click-to-edit -- idle state is a
  truncated button ("+ Note" when empty), click swaps it for an
  autofocused `Input` seeded with the current value; Enter or blur commits,
  Escape reverts. Every interaction stops propagation, since `PlayerRow`'s
  own wrapping `div` is itself a click/Enter/Space "mark as drafted" target
  in Live Draft/Mock Draft. First shipped as its own 9th grid column
  (8rem, trailing after STATUS), then moved per user follow-up requests --
  see below -- to riding inside the PLAYER cell's own flex row (`w-28
  shrink-0`), immediately after the name/badges, with no separate track at
  all. Mirrored in the `md:hidden` mobile stacked card as its own
  full-width final line (editable there too, per the "everywhere"
  decision) -- mobile's layout wasn't touched by the follow-up requests,
  which were about the desktop grid's column order specifically.
- **Real bug found and fixed while adding the column, not caused by
  `NotesCell` itself:** `ROW_GRID_COLUMNS`' `justify-items-start` means a
  grid item defaults to sizing itself to its own CONTENT rather than
  stretching to fill its track. The PLAYER cell (name + an optional
  "Best value & need"-style badge) was never actually clamped to its 1fr
  track's real width -- harmless while that track had enough room, but
  NOTES' original 8rem column (on top of Phase 3.9's PROJ) finally
  narrowed it enough, in Live Draft/Mock Draft's two-column layout, to
  expose it: long names + a badge overflowed into the next columns instead
  of truncating. Fixed with an explicit `w-full` on the PLAYER cell (and,
  for the same reason, on `NotesCell`'s own idle-state button) -- `width:
  100%` on a grid item resolves against the grid area regardless of
  `justify-items`, giving `min-w-0`/`truncate` a real boundary to shrink
  against. Known residual edge case, not further chased: a very long name
  sharing a row with the longest badge label ("Best value & need") can
  still lose the name entirely in Live/Mock Draft's narrower two-column
  layout -- the badge (`shrink-0`) wins the remaining space, same
  trade-off this file already made for STATUS's badge.
- **Follow-up (same session, three user requests):** "move NOTES next to
  the name" (2nd column, still its own track) landed first, but even
  positioned right after PLAYER, a separate fixed track still put NOTES a
  whole `minmax(0,1fr)` track-width away from the actual rendered name
  text for any name shorter than the track -- PLAYER stretches to fill all
  leftover space regardless of how short the name is, so "next to" wasn't
  literally true. "Align notes right next to the name" landed the real
  fix: NOTES has no track of its own at all now -- it's rendered inside
  PLAYER's own flex row, so it always sits immediately after whatever that
  row's actual name/badge content is, independent of track width.
  `PlayerRowHeader` mirrors this: PLAYER's header cell is now a small flex
  row containing the PLAYER sort button plus a muted "NOTES" label, not
  two separate grid items (and needed the same `w-full`/`min-w-0`
  treatment as the row's own PLAYER cell -- missing it there caused a real
  header-overflow-into-PPG bug at a narrow enough width, caught by the
  third request below).
- **Third follow-up: "display the entire note unless it needs to be
  truncated for the other columns from resizing the app."** `NotesCell`'s
  idle-state width switched from a fixed `w-28` (a modest but arbitrary
  budget, independent of how much room was actually free) to `flex-1
  min-w-0` -- it now claims whatever's left in PLAYER's flex row after the
  name/badges, showing the full note whenever there's room and only
  truncating once the row is genuinely tight. Fixing this surfaced the
  header-overflow bug mentioned above (testing at a narrow viewport to
  confirm graceful truncation is what exposed it) -- `PlayerRowHeader`'s
  PLAYER+NOTES wrapper span was missing `w-full`/`min-w-0`, so under
  `justify-items-start` it sized to its own (now wider, "PLAYER + NOTES")
  content instead of clamping to the track, overlapping into PPG's header.
- **Threading:** `notes`/`onNoteChange` added as required props on
  `PlayerBoardRows` and the combined `PlayerBoard` (unlike `onSelect`/
  `recommendations`, which are Live/Mock-only and stay optional) --
  `CheatSheet.tsx`, `LiveDraftBoard.tsx`, and `MockDraftSimulator.tsx` each
  call `usePlayerNotes()` and pass it down. `LibraryView`'s component
  gallery gets its own local, non-persisted `useState` instead of the real
  hook -- its fixture ids ("g1".."g4") aren't real players and would
  otherwise write fake entries into the real, shared `playerNotes` key.
- **Verified**: this repo's established test convention is pure-function/
  hook tests only (confirmed via a grep -- no prior use of
  `@testing-library/react`'s `render()` anywhere in the suite), so
  `usePlayerNotes()` got full unit coverage (9 tests: persistence, trim,
  empty-clears, multi-player independence, malformed-data recovery) while
  the click-to-edit UI itself was verified live in the running dev server
  -- add/edit/persist-across-reload on Cheat Sheet, the same note appearing
  in Live Draft and Mock Draft, an edit made from Mock Draft reflecting
  back on Cheat Sheet, and the mobile stacked-card variant. 153/153 tests,
  `tsc -b` and `eslint` clean (same pre-existing warning category only).

## Phase 3.11 — Rookie coverage gap (depth-chart relevance signal) — done

User report: specific named rookies (Denzel Boston, Antonio Williams, Ted
Hurst) missing from the app. Investigated live rather than patching those 3
names: of 316 active rookies in Sleeper's own player data, **294 were
missing** -- the "Player universe boundary" rule (FR1.2/1.3.2) keeps a
player only via prior-season stats (rookies have none by construction) or
an FFC ADP match, and FFC's community-mock-draft ADP simply doesn't cover
every rookie a team has actually rostered. Denzel Boston made it in only
because FFC happened to have him ranked; Antonio Williams and Ted Hurst
didn't, despite Sleeper listing both on a real depth-chart slot (WR3/WR4 --
the same tier Boston sits at).

- **Signal chosen after checking what's actually available, not a guess:**
  Sleeper's own player dump (already fetched in step 2, no new API call)
  includes `depth_chart_order` -- whether a player currently holds a real
  slot on their team's depth chart. Checked live: of the 294 missing
  rookies, only 60 have one; the other 234 have no depth-chart listing at
  all (genuine camp bodies). Confirmed with the user before implementing:
  add the 60ish via this signal, not all 294 -- "recently listed" should
  mean "actually on the roster," not "any name in Sleeper's database."
- **`refresh-data.ts`:** `UniversePlayer` gains `depthChartOrder` (captured
  in `buildUniverse()`, straight from the already-fetched Sleeper dump).
  The relevance filter's OR gains a third clause: `depthChartOrder !==
  null`. New diagnostic log line reports how many were kept via this
  signal alone (90 in the first live run -- more than the 60 rookie-only
  estimate, since the signal isn't rookie-gated; it also catches non-rookie
  veterans with a real slot but no stats/ADP yet, e.g. a recent signing).
- **Real second bug this forced a fix for, in `rankings.ts`:** even once
  shipped in `players.json`, a player with neither VORP nor ADP was still
  being silently dropped at runtime -- `buildRankings`'s blend step had a
  bare `continue` for "nothing to rank on." Confirmed with the user first:
  these players should still be *shown* (findable by search/position
  filter, PPG/ADP reading "--"), landing in the same tier number as the
  worst-ranked evaluated player -- not a 7th tier, not excluded from the
  k-means tiering input (a cluster of identical sentinel valueScores would
  have distorted tier boundaries for everyone else), sorted by name among
  themselves. `Player.projectedPoints` (Phase 3.9) still populates
  normally for them where Sleeper has a projection, since that's an
  independent signal from VORP/ADP.
- **Verified**: `npm run refresh-data` run live end-to-end -- universe grew
  842 -> 932 players (90 kept via depth-chart slot alone), all three
  reported names confirmed present and correctly positioned (Ted Hurst:
  Tier 6, PPG/ADP "--", PROJ 97.9 from Sleeper's own projection). 4 new
  `rankings.test.ts` cases (shown not dropped, correct bottom tier,
  doesn't distort other players' tiers, multiple unranked players sort by
  name). 157/157 tests, `tsc -b` and `eslint` clean.

## Phase 3.12 — Personal recommendation preferences (Config toggles) — done

User request: "don't recommend QBs, I'll pick it myself," "don't recommend
defenses," "don't recommend kickers until round 10+" -- three real-world
drafting preferences as Config toggles. Asked clarifying questions first
since `getRecommendations` (RecommendationPanel.tsx) has three call sites,
not one: your own Live Draft panel, your own Mock Draft panel, and
`simulator.ts`'s bot pick logic (every bot opponent in Mock Draft). Two
decisions confirmed with the user before implementing:

- **Scope: your own panel only, never bots.** Bots represent other real
  drafters, who don't share your personal preferences -- and this is also
  the only option that works cleanly, since bots never carry turn/round
  context today (`simulator.ts` calls `getRecommendations` with no
  `turnContext`), so a round-based kicker rule couldn't even be computed
  for them without new plumbing.
- **Kicker gating: round threshold ONLY, doesn't stack with the existing
  "no slack left" rule.** A kicker becomes eligible purely once the
  current round >= your threshold, regardless of bench state -- simpler,
  matches what was described literally. (DST keeps the unchanged
  `noSlackLeft` gate when not excluded entirely.)

- **`types.ts`:** new `RecommendationSettings { excludeQB, excludeDST,
  kickerMinRound }` + `DEFAULT_RECOMMENDATION_SETTINGS` (`kickerMinRound:
  10`), nested on `DraftConfig.recommendationSettings` (same
  partial-merge-safe persistence pattern as `rosterSlots` in
  `draftConfig.ts`).
- **`RecommendationPanel.tsx` (`getRecommendations`):** gains an optional
  6th parameter, `preferences?: RecommendationSettings` -- omitted entirely
  by `simulator.ts`'s bot call site (unaffected, old behavior exactly),
  passed by both of your own panels as `config.recommendationSettings`.
  `excludeQB`/`excludeDST` are enforced once, by filtering the `available`
  pool itself at the top of the function, so `bestValue`, `bestAtNeed`, and
  even cliff-detection all naturally never consider an excluded position --
  no need to re-check the exclusion in several separate places. K's
  eligibility (`kickerEligible`) and DST's (`dstEligible`) are now computed
  independently instead of sharing one `draftOutOfSlack` flag: DST always
  uses `noSlackLeft`; K uses that too when no preferences were given (bots)
  but switches to a pure round check (`currentRound >= kickerMinRound`,
  derived from `turnContext.currentPick` via `pickNumberToRound`) once
  preferences ARE given. A real interaction worth knowing: once ANY
  preferences object is passed, K's gate is always round-based, even if the
  caller left `kickerMinRound` at its default -- with preferences given but
  no `turnContext` (Mock Draft's setup screen, before a run exists), K
  simply isn't eligible yet rather than falling back to the old rule.
- **`DraftConfigForm.tsx`:** new "Recommendations" card -- two `Switch`
  toggles (new `components/ui/switch.tsx`, built on the `radix-ui` unified
  package already a dependency for `Select`/`Tabs`/etc., so no new
  dependency needed) plus a number input for the kicker round threshold.
- **Verified**: 6 new `RecommendationPanel.test.ts` cases (QB excluded from
  both lines even as the objective top pick, DST excluded even once
  eligible, kicker round-gate ignoring bench state, preferences-without-
  turnContext leaves K ineligible rather than throwing, bots fully
  unaffected even when config's own preferences are maximally strict).
  Live-verified in the running dev server: the Config toggles persist and
  render correctly, and -- after discovering the first live check was
  inconclusive because the current top-`valueScore` player already wasn't
  a QB (PPG-sorted tier display isn't the same order as `valueScore`) --
  confirmed definitively by drafting away every player ranked ahead of a
  QB: `excludeQB=false` correctly recommends the QB as "Best at need";
  `excludeQB=true` correctly skips it for the next-best need. 164/164
  tests, `tsc -b` and `eslint` clean (same pre-existing warning category
  only).

## Phase 3.13 — Multiple named live drafts (session switcher) — done

User request: "there's currently no function to reset live draft. we should
store the results, but enable multiple live drafts. name the draft by date
and time." The old `reset()` destructively wiped Live Draft's single stored
draft with no way back -- the actual gap wasn't "add an undo for reset," it
was that Live Draft only ever supported one draft at a time, so starting
fresh always meant losing the last one. Asked two clarifying questions
before implementing:

- **Where to switch between saved drafts: a switcher inside the Live Draft
  page itself** (not a separate page/route) -- kept the whole feature on
  the one page it belongs to.
- **Once you start a new draft, can you go back and add picks to an older
  one: yes, fully re-enterable** -- not permanently read-only once you
  move on. This is what makes it a real replacement for `reset()`, not
  just a rename of it.

- **`types.ts`:** new `LiveDraftSession { id, name, createdAt, teamCount,
  rounds, state: DraftState }` -- one saved draft. `name` is
  auto-generated from `createdAt` via the new shared `formatTimestamp`
  (`utils.ts`, also now used by Config's data-freshness display -- was
  previously duplicated locally there). `teamCount`/`rounds` are frozen on
  the session once it has its first pick, deliberately **not** read live
  from `DraftConfig` the way `scoringType`/`rosterSlots`/
  `recommendationSettings` still are: those only affect ranking/display and
  are safe to always show fresh, but `teamCount`/`rounds` determine
  snake-order pick attribution and completion for that specific draft.
  Sessions now realistically can represent different leagues (a 10-team and
  a 12-team league both being tracked isn't unusual) -- without freezing,
  switching to an older session after changing Config for a *different*
  league would silently misattribute or miscount that older draft's own
  picks. While a session still has zero picks, `teamCount`/`rounds`/
  `pickSlot` stay synced to live `DraftConfig`, same "syncable pre-pick,
  locked after" rule `pickSlot` alone already had before sessions existed.
- **`draftState.ts`:** replaced the single-draft `liveDraftState` key +
  `useLiveDraftState` hook with `liveDraftSessions` (a `{ sessions,
  activeSessionId }` list) + `useLiveDraftSessions`. One-time
  `migrateLegacyLiveDraftState`: wraps whatever was in the old
  `liveDraftState` key into a single named session (using the live
  `DraftConfig` as the best-available guess for that in-progress draft's
  `teamCount`/`rounds`, since the old shape never recorded them), then
  deletes the legacy key so migration only ever runs once. Exposes
  `startNewSession` (creates + switches to a fresh empty session, keeping
  every prior session intact -- this is what replaces `reset()`),
  `switchToSession`, and `deleteSession` (removing the active session
  switches to the next-newest remaining one, or creates a fresh empty one
  if none remain -- Live Draft always has an active session to show).
  `hasActiveLiveDraftPicks` (renamed from `hasLiveDraftPicks`) now checks
  only the *active* session -- a different, non-active session having picks
  doesn't lock Config, since the lock exists to protect whichever draft
  you're actively adding to.
- **`LiveDraftPage.tsx` / `LiveDraftBoard.tsx`:** toolbar gained a session
  switcher (`Select` of session names, newest first, showing each session's
  `name`) + "New draft" button (no confirmation -- old sessions are never
  lost) + a "Delete this draft" icon button gated behind an `AlertDialog`
  confirmation (deletion IS destructive, unlike starting a new draft). The
  old Reset button/confirmation dialog is fully removed. `LiveDraftBoard`
  computes an `effectiveConfig` (`useMemo`) merging live `config` with the
  active session's frozen `teamCount`/`rounds`/`pickSlot`, and every
  internal reference that used to read `config.X` directly now reads
  `effectiveConfig.X` (rankings, recommendations, roster summary, pick
  log) -- verified via grep that no direct `config.` reference remains in
  the file.
- **Verified**: `draftState.test.ts` rewritten against the new
  `LiveDraftSession`/`useLiveDraftSessions` API (migration, session
  auto-creation, `hasActiveLiveDraftPicks` scoped to the active session
  only, the teamCount/rounds/pickSlot sync-while-empty regression covering
  all three frozen fields now instead of just `pickSlot`, `startNewSession`/
  `switchToSession`/`deleteSession`, and that raising `config.rounds` no
  longer un-sticks an already-complete session now that `rounds` is frozen
  per-session -- a deliberate behavior change from the old always-live
  `config.rounds` read). 169/169 tests, `tsc -b` and `eslint` clean (same
  pre-existing warning category only). Live-verified in the running dev
  server via two Playwright scripts: (1) session switcher renders, marking
  a pick advances the active session, "New draft" creates and switches to
  an empty session while the prior one's pick is preserved and reachable
  again via the switcher (fully re-enterable), delete-with-confirmation
  removes a session and falls back to the next-newest; (2) a pre-existing
  legacy `liveDraftState` entry migrates into a single session with its
  picks/pickSlot/currentPick intact and the legacy key removed, and the
  teamCount-freezing scenario end to end: Config's team-count field is
  disabled while the active session has picks, changing team count after
  switching to an empty session only affects that new session, and
  switching back to the original session shows it never moved off its own
  original team count.

## Phase 3.14 — Star ratings (STAR column + "Star" position filter) — done

User request: a 4-star click-to-rate widget on every player row, plus a
"Star" option in the position-tab filter that shows only rated players.
Asked clarifying questions first since the two obvious design points both
had a low-effort default that matched existing architecture, but were worth
confirming rather than assuming:

- **Visible/editable everywhere, like NOTES** -- Cheat Sheet, Live Draft,
  and Mock Draft all show and can set the same rating, not a Cheat-Sheet-
  only annotation. Reuses `playerNotes.ts`'s exact shared-hook pattern.
- **"Star" is a single tab in the existing single-select position `Tabs`
  row**, mutually exclusive with a real position (matches the row's
  existing architecture exactly -- `positionFilter` was already a single
  value, not a set) -- not a separate combinable "starred AND this
  position" toggle.
- **Any rating (1-4) counts as "starred"** for the filter -- no minimum-
  star threshold control in v1.

- **`playerRatings.ts`** (new): `usePlayerRatings()`, line-for-line the
  same shape as `usePlayerNotes()` -- one `localStorage.playerRatings` map
  (`Record<playerId, 1-4>`), shared across all three modes, never fed into
  `valueScore`/VORP/tier. `setRating(id, 0)` clears the entry entirely
  (never persisted as 0), matching `setNote`'s "empty clears" convention.
- **`PlayerRow.tsx`**: new `StarRating` widget (four small `Star` buttons,
  filled up to the current rating; clicking the already-set star clears
  back to 0 rather than getting stuck once set) in a new STAR grid column
  -- leftmost, before POS, both in the desktop 9-column grid
  (`ROW_GRID_COLUMNS`) and the mobile stacked card. Every star click calls
  `stopPropagation()`, same reason as `NotesCell` -- the row itself is a
  "mark as drafted" click target in Live/Mock Draft.
- **`PlayerBoard.tsx`**: new `PositionFilterValue = Position | "ALL" |
  "STARRED"` -- kept separate from `Position` itself (which also drives
  `RosterSlots`/`FLEX_ELIGIBLE_POSITIONS`/scoring, none of which "starred"
  means anything to). `filterPlayers` gained a required 4th `ratings`
  parameter; the "STARRED" branch checks `(ratings[p.id] ?? 0) > 0`
  regardless of position. The "Star" tab renders a `Star` icon instead of a
  position code. `usePlayerBoard`/`PlayerBoard`/`PlayerBoardRows` all gained
  a required `ratings`/`onRatingChange` pair (same "required, not internally
  sourced" contract `notes`/`onNoteChange` already had) -- required rather
  than each hooking `usePlayerRatings()` internally, so every caller's STAR
  column and STARRED-tab filter read the exact same hook instance instead
  of two independent copies that could drift a render apart.
- **`CheatSheet.tsx`/`LiveDraftBoard.tsx`/`MockDraftSimulator.tsx`**: each
  gained one `usePlayerRatings()` call (alongside the existing
  `usePlayerNotes()` call), threaded down to `PlayerBoard`/`usePlayerBoard`/
  `PlayerBoardRows` exactly like `notes`/`setNote` already is.
  `LibraryView.tsx` gained an isolated, non-persisted `galleryRatings` demo
  state, same reasoning as its existing `galleryNotes` -- the gallery's
  synthetic "g1".."g4" fixture ids must never write into the real, shared
  `playerRatings` key.
- **Verified**: `playerRatings.test.ts` (new, mirrors `playerNotes.test.ts`
  exactly: persistence, clearing via 0, multi-player independence, survives
  remount, malformed/out-of-range data dropped on read) + 6 new
  `PlayerBoard.test.ts` cases for the STARRED branch of `filterPlayers`
  (any rating counts, ALL doesn't implicitly include ratings, empty when
  nothing's rated, combines with name search via AND, a stored 0 counts as
  unrated). 182/182 tests, `tsc -b` and `eslint` clean (same pre-existing
  warning category only). Live-verified in the running dev server via
  three Playwright scripts covering: clicking a star persists it and
  clicking the same star again clears it; the STARRED tab shows exactly
  the rated player(s) and works identically on both Cheat Sheet and Live
  Draft; a rating set on one page is immediately visible/shared on
  another (confirming the single-shared-store design, not per-mode
  copies); the STAR column renders in both the desktop grid and the
  mobile stacked card (discovered along the way: `PlayerRow` renders BOTH
  layouts into the DOM simultaneously and toggles visibility via
  `hidden md:grid`/`md:hidden` CSS, not conditional rendering -- every
  row's rate buttons appear twice in a raw DOM query, `:visible` is
  required to count only the one the viewport is actually showing).

## Phase 3.15 — Player-name Google search link — done

User request: clicking a player's name opens a new browser tab to
`https://www.google.com/search?q=google+fantasy+football+tips+for+[name]`.
Asked clarifying questions first since Live Draft/Mock Draft's whole row is
already a click target (marks the player drafted), which the literal
request's click target -- the name text -- sits inside:

- **Applies everywhere (Cheat Sheet, Live Draft, Mock Draft), same as
  NOTES/STAR** -- not Cheat-Sheet-only. Clicking the name specifically
  opens the link and does NOT also mark the player drafted; clicking
  anywhere else on the row in Live/Mock Draft still marks them drafted,
  unchanged.
- **Hover-only affordance** -- no persistent icon added to every row; the
  name gets a color + underline cue on hover, matching NOTES' ("+ Note",
  muted until hover) and STAR's existing "plain at rest" pattern.

- **`PlayerRow.tsx`**: new pure `googleFantasyTipsUrl(playerName)` (uses
  `URLSearchParams` for encoding, not manual string concatenation, so an
  apostrophe/period in a real name like Ja'Marr Chase or T.J. Hockenson
  encodes correctly rather than breaking the query) + new `PlayerNameLink`
  component wrapping a real `<a target="_blank" rel="noopener noreferrer">`
  (not a JS `onClick`/`window.open` handler, so middle-click/Ctrl-click/
  right-click "open in new tab" and keyboard activation all work exactly
  like any other link) in a `Tooltip` (`"Search fantasy football tips for
  {name}"`, reusing the same `Tooltip`/`TooltipTrigger`/`TooltipContent`
  primitives `Badge`'s own `tooltip` prop already wraps, not a plain
  native `title`). Both `onClick` and `onKeyDown` call `stopPropagation()`,
  same reasoning as `NotesCell`/`StarRating` -- without it, opening the
  link (by click or by keyboard) would also fire the row's own "mark as
  drafted" handler underneath it. Replaces the plain name `<span>` in BOTH
  the desktop grid and the mobile stacked card (one shared component, not
  duplicated markup in each place).
- **Verified**: new `PlayerRow.test.ts` (this file's first test file --
  `googleFantasyTipsUrl`'s URL shape, and a round-trip decode test for
  names with characters that need percent-encoding). 185/185 tests,
  `tsc -b` and `eslint` clean (same pre-existing warning category only,
  now also on this file for its own new exported pure function). Live-
  verified in the running dev server via two Playwright scripts: the
  built href's exact literal shape and its `q` param containing the
  clicked player's own name; clicking the name opens a genuinely separate
  tab (Cheat Sheet's own tab never navigates); clicking a player's name in
  Live Draft does NOT advance the pick counter, while clicking elsewhere
  on that same row still does (the existing draft-click behavior,
  confirmed unbroken); the link also renders and works on Mock Draft's
  your-turn board and on the mobile stacked-card layout.

## Phase 3.16 — Power ranking (completed-draft team ranking) — done

User request: "create a 'power ranking' of a completed live draft teams."
Asked clarifying questions first since "power" needed a concrete definition
and Mock Draft already shares `AllTeamsRosterSummary` with Live Draft's
finished view:

- **Ranking basis: total PROJ (Sleeper season-point projection), not
  `valueScore`.** The most literal reading of "power ranking" -- how many
  points is this team projected to score -- and PROJ is forward-looking
  (accounts for a new team situation a historical-PPG average can't),
  unlike the live recommendation engine's signal. Still purely a post-draft
  summary, not wired anywhere near the live engine -- PROJ stays
  display-only everywhere else, same non-goal as before this phase.
- **Best STARTING lineup only, bench excluded** -- matches how real
  fantasy power rankings work ("what can this team put on the field").
- **Both Live Draft and Mock Draft**, for consistency -- Mock Draft already
  reuses `AllTeamsRosterSummary`, so adding this to only one would be an
  inconsistent, easy-to-forget gap.

- **`RosterPanel.tsx`**: new `projectedStartingLineupTotal(draftedIds,
  players, rosterSlots)` -- deliberately NOT `bucketRoster`'s draft-order
  greedy fill (that function's own doc comment already says it's a display
  bucketer, not an optimizer). For each named position, the top
  `rosterSlots[position]` players by `projectedPoints` fill that slot
  (provably optimal -- a named slot can only be filled by that exact
  position, so it should always take its own best available); every
  remaining RB/WR/TE competes for the shared FLEX slot(s), taking the
  best-remaining regardless of position. A null `projectedPoints` counts
  as 0 but still occupies a slot if nothing better is available (a real
  team owner has to start someone). New `rankTeamsByProjectedPoints`
  (pulled out of the component so the sort/tiebreak logic is directly
  unit-testable) sorts every team descending by that total, ties broken by
  team slot ascending. New `PowerRanking` component -- a simple Rank/Team/
  Projected-points table, reusing the exact same `Card` styling as
  `AllTeamsRosterSummary` -- rendered in both `LiveDraftBoard.tsx` and
  `MockDraftSimulator.tsx`'s finished-state view, right above
  `RosterPanel`/`AllTeamsRosterSummary` as the "who won the draft" headline
  summary.
- **Verified**: new `RosterPanel.test.ts` cases for
  `projectedStartingLineupTotal` (named-slot capacity respected, FLEX
  correctly position-blind rather than "overflow from whichever position
  has extra," bench never counts, a null projection counts as 0, a stale
  drafted id is skipped, and -- the one genuinely interesting property --
  the algorithm promotes the best players into available slots regardless
  of draft order, unlike `bucketRoster`) and `rankTeamsByProjectedPoints`
  (descending sort, tie-break by team slot, one row per team even with
  zero picks). 195/195 tests, `tsc -b` and `eslint` clean (same
  pre-existing warning category only). Live-verified by running an actual
  mock draft to completion in the running dev server via Playwright: the
  Power ranking card renders with one row per team, sorted strictly
  descending by projected points, with exactly one row labeled "(you)."

## Data model (shared across phases)

```
DraftConfig { teamCount, pickSlot, scoringType, rosterSlots: {QB,RB,WR,TE,FLEX,DST,K,BENCH}, rounds, recommendationSettings: {excludeQB,excludeDST,kickerMinRound} }
Player { id, name, team, position, byeWeek, injuryStatus, adpRank, adpValue, pointsPerGame, projectedPoints, vorp, valueScore, tier }
DraftPick { pickNumber, teamSlot, playerId }
DraftState { pickSlot, picks: DraftPick[], currentPick: number }
LiveDraftSession { id, name, createdAt, teamCount, rounds, state: DraftState }  -- one saved Live Draft; see Phase 3.13
PlayerNotes: Record<sleeperPlayerId, string>  -- localStorage.playerNotes, independent of the above (see Phase 3.10)
PlayerRatings: Record<sleeperPlayerId, 1-4>  -- localStorage.playerRatings, independent of the above (see Phase 3.14)
```

- `DraftConfig.pickSlot` is your **real** draft position — set once in Config, used by Live Draft's snake-order math ("which picks are mine").
- `DraftState.pickSlot` is what the snake-order math actually reads at runtime. Each Live Draft `LiveDraftSession` initializes it from `DraftConfig.pickSlot` and keeps it (and `teamCount`/`rounds`) in sync **only while that session has no picks yet** -- see Phase 3.13. Mock Draft's single `mockDraftState` initializes it from `DraftConfig.pickSlot` too, **but each new mock run lets you override it** without writing back to `DraftConfig`.
- `picks` is an **ordered array**, not a map — order is required for the round-by-round summary and is what makes undo trivial (pop the last entry). "Your roster" and "which team drafted whom" are both derived views over `picks`, not separately tracked state.
- Live Draft and Mock Draft use separate `localStorage` keys: Live Draft supports multiple independently-resumable named sessions (`liveDraftSessions`, a `{ sessions: LiveDraftSession[], activeSessionId }` list -- see Phase 3.13), while Mock Draft keeps a single disposable `DraftState` (`mockDraftState`).
- `DraftConfig.teamCount` and `DraftConfig.pickSlot` are **locked while the ACTIVE `liveDraftSessions` session has picks** (a different, non-active session having picks doesn't lock anything). `scoringType` stays editable anytime. Mock Draft has no such lock.

## Proposed structure

```
fantasy-vibe/
  .agent/
    instructions.md
    escalation-levels.md
    commands.md
    memory/
  scripts/
    refresh-data.ts          # fetch -> crosswalk join -> aggregate -> filter -> write; logs match/unmatch counts
  src/
    data/
      id-overrides.json       # hand-maintained fixes for FFC name-matching misses (committed, not generated)
      *.json                  # generated by refresh-data (players, adp, schedules), gitignored
    lib/
      utils.ts                # shadcn cn()
      sleeper.ts
      scoring.ts               # points-per-game under Standard/Half/PPR from aggregated stats
      rankings.ts              # VORP + ADP blend, k-means tiering
      draftState.ts            # ordered picks[], derived roster/turn views, undo, localStorage (Phase 2)
      simulator.ts             # Phase 3 -- calls rankings.ts's recommendation fn + injected randomness, no separate valuation logic
    components/
      ui/                     # shadcn primitives (done -- Phase 0)
      shell/AppShell.tsx      # persistent sidebar (done -- Phase 0)
      library/LibraryView.tsx # component gallery, dev-only route (done -- Phase 0)
      draft/
        DraftConfigForm.tsx
        PlayerBoard.tsx        # tier-grouped board; reused by all 3 modes
        PlayerRow.tsx          # + PlayerRowHeader -- shared grid template, sticky header
        TierBadge.tsx
        RosterPanel.tsx        # reused by Phase 2 + 3
        RecommendationPanel.tsx # reused by Phase 2 + 3
        CheatSheet.tsx
        LiveDraftBoard.tsx     # Phase 2
        MockDraftSimulator.tsx # Phase 3
    pages/                    # route-level page components (done -- Phase 0, placeholders)
    App.tsx
  CLAUDE.md
  DESIGN.md
  PRD.md
  IMPLEMENTATION_PLAN.md
  components.json
  package.json / vite.config.ts / tsconfig.json / .nvmrc / .gitignore
```

## Verification

- Phase 0: `npm run dev` boots, `/components` route renders the gallery, `npx @google/design.md@0.4.0 lint DESIGN.md` passes, `gh repo view Patrick-M-Bourget/fantasy-vibe` confirms the remote exists. **Done** — verified via Playwright screenshot (no browser extension connected this session); dark theme, sidebar nav, and tier-badge ramp all confirmed rendering correctly after fixing the two Tailwind v4 gotchas in `.agent/memory/lessons.md`.
- `npm run refresh-data` produces valid, non-empty JSON snapshots and prints a match/unmatch summary; spot-check one known player's crosswalk join and ADP/points by hand; unmatched count should be near-zero.
- `npx tsc -b && npx eslint .` clean after each phase.
- Unit tests before marking each phase done:
  - `scoring.ts` — point calculations per format
  - `rankings.ts` — VORP computation against a known fixture, k-means tier clustering, and the rookie (no-stats) fallback path
  - `draftState.ts` — pick tracking, undo, the `localStorage` round-trip, and separately the **snake-order math** — an off-by-one here is easy to introduce and would silently mis-attribute every even round
- Manual dev-server pass per phase: 0. Load the app twice in a row → second load reads Sleeper data from `localStorage` (no second 14MB network fetch); click "Refresh now" → forces a refetch and updates the timestamp; inspect `sleeperPlayerCache` in devtools to confirm it holds the filtered subset, not the raw dump
  1. Config form → cheat sheet tiers visibly differ between Standard and PPR; a known elite TE should out-rank a mediocre QB somewhere reasonable (VORP sanity check, not raw-points order)
  2. Mark players drafted → recommendations update, respect roster need, injured players show their badge; undo removes the most recent pick correctly; refresh mid-session → state restores; attempt to edit team count mid-draft → blocked with an explanation
  3. Full mock draft from a mid-slot position → completes with a sane final roster, bots don't ignore roster construction, round-by-round summary matches the pick log
