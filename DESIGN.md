---
version: alpha
name: fantasy-vibe
description: Dark-only design system for a personal fantasy football draft assistant. Dense, data-forward, built to be scanned fast during a live draft.
omitted:
  - section: spacing
    reason: Uses Tailwind v4's default 4px base spacing scale unmodified -- no custom pixel values needed. See the Spacing section below for the named roles layered on top of that scale.
colors:
  background: "#0d0d0d"
  foreground: "#ffffff"
  card: "rgba(26,26,25,0.72)"
  card-foreground: "#ffffff"
  popover: "rgba(26,26,25,0.85)"
  popover-foreground: "#ffffff"
  primary: "#c98500"
  primary-foreground: "#0d0d0d"
  secondary: "#202020"
  secondary-foreground: "#fafafa"
  muted: "#141414"
  muted-foreground: "#c3c2b7"
  accent: "#1f1f1f"
  accent-foreground: "#fafafa"
  destructive: "#d03b3b"
  destructive-foreground: "#fafafa"
  positive: "{colors.chart-3}"
  border: "rgba(255,255,255,0.15)"
  input: "rgba(255,255,255,0.15)"
  ring: "#c98500"
  chart-1: "#3987e5"
  chart-2: "#d95926"
  chart-3: "#199e70"
  chart-4: "#c98500"
  chart-5: "#d55181"
  sidebar: "rgba(10,10,10,0.80)"
  sidebar-foreground: "#c3c2b7"
  sidebar-primary: "#c98500"
  sidebar-primary-foreground: "#0d0d0d"
  sidebar-accent: "#1a1a19"
  sidebar-accent-foreground: "#fafafa"
  sidebar-border: "rgba(255,255,255,0.15)"
  sidebar-ring: "#c98500"
  tier-1: "#cde2fb"
  tier-2: "#9ec5f4"
  tier-3: "#6da7ec"
  tier-4: "#3987e5"
  tier-5: "#256abf"
  tier-6: "#184f95"
typography:
  display-lg:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: "34px"
    letterSpacing: "-0.01em"
  headline-md:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: "24px"
    letterSpacing: "-0.005em"
  headline-sm:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: "20px"
    letterSpacing: "-0.0025em"
  body-md:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: "20px"
  body-sm:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: "18px"
  label-md:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: "16px"
    letterSpacing: "0.01em"
  label-sm:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 600
    lineHeight: "14px"
    letterSpacing: "0.04em"
rounded:
  base: "10px"
components:
  sidebar:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    typography: "{typography.label-md}"
  sidebar-active:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.sidebar-accent-foreground}"
  tier-badge:
    typography: "{typography.label-sm}"
    rounded: "{rounded.base}"
  tier-badge-1:
    backgroundColor: "{colors.tier-1}"
    textColor: "{colors.background}"
  tier-badge-2:
    backgroundColor: "{colors.tier-2}"
    textColor: "{colors.background}"
  tier-badge-3:
    backgroundColor: "{colors.tier-3}"
    textColor: "{colors.background}"
  tier-badge-4:
    backgroundColor: "{colors.tier-4}"
    textColor: "{colors.background}"
  tier-badge-5:
    backgroundColor: "{colors.tier-5}"
    textColor: "{colors.foreground}"
  tier-badge-6:
    backgroundColor: "{colors.tier-6}"
    textColor: "{colors.foreground}"
---

## Overview

fantasy-vibe is a solo-use tool for prepping and running a fantasy football draft: a
tiered cheat sheet, a live pick-tracking copilot, and a mock draft simulator, all
built on one shared ranking engine. It has one job during a live draft -- get
scanned in under two seconds between picks -- so the whole system optimizes for
density and instant legibility over decoration. There is no light mode: this is a
personal tool used in whatever room a draft happens to be in, and a single
committed dark theme means every token exists once, with no light/dark parity to
maintain.

## Colors

The palette is a near-black neutral base with one warm accent and one cool
sequential ramp reserved for a single job each -- nothing doubles up.

- **Background (#0d0d0d) / Card (#1a1a19):** Two elevation levels, not one flat
  black. Page background sits slightly darker than cards, popovers, and the
  primary content surface, so raised surfaces read as raised without a shadow
  system -- shadows barely register on a near-black page anyway. `border`
  (and `input`/`sidebar-border`, kept equal to it) sits at 15% white, not
  10% -- checked against a real screenshot of `RosterPanel`/`RecommendationPanel`
  and 10% didn't reliably read as a card edge against near-black, it just
  looked like unstyled text. `[data-slot="card"]` additionally gets a 1px
  inset top highlight (`rgba(255,255,255,0.06)`, hand-authored in
  `index.css` alongside the existing backdrop-blur override) -- a glass
  edge-light, not a new color, so a raised surface reads as catching light
  from above instead of just having a slightly brighter outline.
- **Glass chrome (card / popover / sidebar):** These three surfaces carry
  alpha instead of a solid fill, paired with a `backdrop-blur` (applied via
  `index.css`, targeting each shadcn `data-slot`, not hand-edited into
  `components/ui/*`) so raised chrome reads as translucent glass over
  whatever sits behind it. Alpha is tuned per surface, not uniform: `card`
  (0.72) is ambient background chrome and can afford to be the most
  translucent; `sidebar` (0.80) is persistent and needs to stay legible at a
  glance while navigating mid-draft; `popover` (0.85) is the least
  translucent of the three because it overlays content the user is actively
  reading (a `Select` dropdown opened over the player board) and legibility
  there matters more than the glass effect. **Explicitly excluded:** the
  player data grid (`PlayerRow`/`PlayerRowHeader`) and `tooltip` -- the grid
  is the one surface scanned under real time pressure during a live draft,
  where any translucency competes with reading real values, and tooltip uses
  an inverted, opaque `foreground` fill (a small high-contrast label, not a
  glass panel) so it was never a candidate in the first place.
- **Primary (#c98500):** A warm amber reserved for actions -- buttons, the focus
  ring, the active sidebar item. Deliberately outside the cool-blue family used by
  tier badges below, so "this is clickable" and "this is ranked data" never look
  like the same signal.
- **Destructive (#d03b3b):** Reserved for undo/danger actions (e.g. "undo last
  pick"). Never reused for anything else, so its meaning stays unambiguous the one
  time per draft someone actually needs it.
- **Positive (`{colors.chart-3}`):** Reuses the chart ramp's existing green rather
  than introducing a second green into the palette. Follows the same tinted-badge
  treatment `destructive` already established -- `bg-positive/10 text-positive`,
  full-opacity text on an alpha fill, no inverted foreground -- so it needs no
  `positive-foreground` token; add one only if a solid-fill use case (e.g. a
  "pick confirmed" button) actually shows up. Meant for signed deltas in the
  player grid -- ADP movement since the last refresh, value-over-replacement --
  never for buttons or any other solid surface. At the tinted-badge treatment
  it lands around 5.3:1 against the near-black surface, comfortably inside
  WCAG AA.
- **Tier badges (tier-1 .. tier-6):** A single-hue sequential blue ramp, lightest
  to darkest, tier 1 to tier 6 -- validated as an ordinal ramp (monotonic
  lightness, minimum step gap, light end clear of the surface) rather than picked
  by eye. Tier 1 is the most vivid and draws the eye first; tier 6 is the dimmest,
  receding toward the background, since replacement-level players deserve the
  least visual attention on a board that's read at a glance. This is intentionally
  _not_ a categorical rainbow (one color per tier, arbitrary hues) -- tiers are
  ordered data, and only a sequential ramp actually encodes "better than."

## Typography

Geist Variable throughout -- no serif or display face. Seven role-based sizes
cover everything: `display-lg` for page titles (h1 -- Live Draft, Cheat Sheet,
Config), `headline-md` for panel headers (h2 -- Your Roster, Recommended),
`headline-sm` for a title nested inside a panel (h3 -- a Sheet or AlertDialog's
own title, one step down from the panel that opened it), `body-md`/`body-sm`
for player rows and general copy (`body-sm` is the default for dense tables --
more rows visible without feeling cramped), and `label-md`/`label-sm` for
badges, pills, and metadata (`label-sm` is what tier badges use).

**Where shadcn primitives fit the scale.** Most primitives ship their own raw
Tailwind size (`text-sm`, `text-xs`, `text-base`) rather than a named token --
harmless when it happens to land on an existing step, invisible drift when it
doesn't. Mapped explicitly:

| Component                                                                  | Current raw size                   | Token                                                                                                   |
| -------------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `Button` (default), `Label`, `Tabs` trigger/content, `Select` trigger/item | `text-sm` (14px/500)               | `label-md` -- these are control/action text, not body copy, and label-md's weight (500) already matches |
| `Button` (`xs` size), `Tooltip`, `Select` item description                 | `text-xs` (12px)                   | `label-sm` -- small captions, the exact role label-sm was designed for                                  |
| `Sheet`/`AlertDialog` title                                                | `text-base font-medium` (16px/500) | `headline-sm` -- these are panel titles, not body text                                                  |
| `Sheet`/`AlertDialog` description                                          | `text-sm` (14px/400)               | `body-md` -- already an exact size match, just needs the named token                                    |
| `Sidebar` nav items, group labels, search input, badges                    | `text-sm`/`text-xs`                | `label-md`/`label-sm` -- same control/caption split as the row above, applied to the persistent nav     |

**Deliberate non-fit:** `Input` uses `text-base` (16px) and stays there --
below 16px, iOS Safari zooms the viewport on focus, which no token is worth
reintroducing. Same category of exception as Shapes' badge-radius call below:
documented, not an oversight.

## Shapes

A single base radius (10px) drives every rounded corner via a derived scale
(`sm`/`md`/`lg`/`xl` at 0.6x/0.8x/1x/1.4x the base) so corners stay consistent
without individually tuning each component. Soft enough to feel approachable,
restrained enough not to compete with the data.

One deliberate exception: `Badge` (and any tinted delta chip built on it -- see
Colors' `positive` token) uses a full pill radius (shadcn's `rounded-4xl`
default, left as-is rather than folded into the base-radius scale) instead of
`rounded.base`. Badges are small, discrete tags meant to read as a distinct
shape from the app's cards/rows/buttons -- a capsule reads as "tag" more
legibly at that size than a softened rectangle does.

## Spacing

Named roles over Tailwind v4's own 4px-step scale. Before this section
existed, every component picked its own padding/gap value for the same job
-- a full-app audit found 40+ distinct spacing values in use across ~15
files with no documented reason to prefer one over another (a few patterns,
like a sticky-toolbar padding pair, were duplicated verbatim across three
unrelated components). Two rhythms, because chrome and the player grid solve
different problems. Only single-CSS-property roles (padding/margin-top/gap)
get a real `@utility` class in `index.css` -- hand-authored, since the
`npx @google/design.md` export covers colors/typography/radius, not custom
utilities, same category of documented exception as the hand-authored
`backdrop-blur`/`sidebar-menu-button` overrides already in that file. Stack
rhythm (`space-y-*`) stays as Tailwind's own utilities used directly and
just named here -- `space-y-N` is already unambiguous and canonical;
reimplementing its sibling-margin mechanism as a custom utility would add
fragility for no enforcement gain. This is also why Spacing stays in the
frontmatter's `omitted` list above -- the roles are real CSS now, but not
frontmatter-generated tokens.

**Comfortable (chrome -- pages, cards, panels, forms, sidebar):**

- `page-padding` (24px, `padding`): outer padding around a page's main
  content area -- `AppShell`'s content wrapper.
- `section-gap` (24px, `margin-top`): space between a page's header block
  and the content below it -- identical on every page via `PageHeader`.
- `title-gap` (8px, `margin-top`): space between a page's `h1` and its
  subtitle/description -- repeats identically across every page and
  `LibraryView`.
- `header-gap` (12px, `gap`): inline gap in a title row's own actions (a
  status pill next to an `h1`) or a label-and-button row.
- `inline-gap` (6px, `gap`): space between an icon and its adjacent label --
  the dominant existing convention for this job.
- `layout-gap` (24px, `gap`): gap in a two-column/sidebar-split layout (a
  board's rows next to its roster/recommendation sidebar).
- `toolbar-padding` (`padding-top` 16px / `padding-bottom` 8px): a sticky
  toolbar wrapper's padding -- the same pair appeared verbatim in three
  separate board components before this existed.
- `stack-gap-loose` (`space-y-6` / 24px): card-to-card or panel-to-panel
  stacking within a page.
- `stack-gap` (`space-y-4` / 16px): default vertical rhythm between related
  stacked elements -- also `Card`'s own internal padding (`--card-spacing`).
- `stack-gap-tight` (`space-y-3` / 12px): a tighter stack for closely
  related items, e.g. adjacent form fields.
- `micro-gap` (`space-y-0.5` / 2px): a tightly-bound two-line stack that
  should read as one visual unit, e.g. a roster slot's label above its
  player names, or a recommendation's label above its player line. A dense
  list's own row-to-row rhythm (e.g. `PickLog`'s `space-y-1`) is a different,
  looser job and stays a plain, undocumented value -- not every repeated
  number needs a name, only ones doing the same conceptual job.

**Dense (the player grid only -- deliberately tighter, per the row-density
Do/Don't below):**

- `row-padding` (8px vertical / 12px horizontal, `padding-block`/
  `padding-inline`): `PlayerRow`'s values, formalized rather than changed.
- `row-column-gap` (12px, `gap`): gap between grid columns
  (`ROW_GRID_COLUMNS`).
- `row-inline-gap` (6px, `gap`): gap within a single cell's own content,
  e.g. a player's name next to its badge -- same value as chrome's
  `inline-gap`, not a coincidence: an icon-to-label relationship reads the
  same at any density.

## Motion

Two speeds, both `ease-out`, and both scoped to chrome -- never the data grid:

- **150ms** for the smallest interactions: row hover, badge/button hover.
  Fast enough that it never feels like a delay between a cursor moving and
  the UI responding.
- **200ms** for anything that changes layout or visibility: popovers,
  dropdowns, the sidebar. shadcn/Radix's own open/close animations already
  run at this speed, so custom transitions match rather than compete.

Elevation-on-hover uses the same tool as static elevation -- a lighter
background/border/ring step, never a drop shadow (shadows barely register on
this near-black page, per the Colors section above) and never `scale()`.
Scale reads as playful/bouncy at low density; this app renders dozens to
hundreds of list rows and buttons at once, where a scaled hover would be
visual noise rather than feedback. The one deliberate exception in the
opposite direction is the player data grid: rows get a `transition-colors`
tint on hover and nothing else (no elevation, no border) -- during a live
draft the grid is scanned, not admired, and it's the one place motion should
be almost invisible.

**Ambient motion (`pulse-ring`):** everything above is interaction-triggered
(hover/focus/click) -- there is exactly one _ambient_, looping exception:
`DraftStatusPill` pulses a `primary`-colored ring when `isYourTurn`. Justified
narrowly, not as a general license for ambient motion elsewhere: it's the
single highest-stakes instant in the app (the one moment per pick the user
must act on), it's the only persistent header element, and it's gated to a
state that's rare and temporary (your turn, once per your own picks) rather
than something visible continuously. 2s ease-in-out, well outside the
150/200ms interaction-timing scale above -- a breathing loop reads as urgency
at that pace; anything close to interaction speed would read as flashing/
broken instead. Respects `prefers-reduced-motion` by contract (baked into the
utility itself, not layered on separately) -- the static
`border-primary bg-primary/10` fill carries the same signal without motion,
so nothing is lost if the animation is off.

## Components

Most components (button, card, input, select, tabs, badge) are shadcn/ui
primitives -- they already consume the semantic tokens above by convention
(`primary`, `border`, `card`, etc.), so their token usage isn't redocumented
here. Two pieces are bespoke to this app and get their own tokens:

- **Tier badge (`tier-badge-1` .. `tier-badge-6`):** The one place all six tier
  colors are used together. Tiers 1-4 sit on light-enough backgrounds for dark
  text (inverted from the rest of the dark UI, which is what makes the badge pop
  as a distinct, glanceable marker); tiers 5-6 sit on darker steps of the same
  ramp, so they flip to light text instead -- each pairing chosen for WCAG AA
  contrast (4.5:1), not by eye.
- **Sidebar (`sidebar` / `sidebar-active`):** The persistent app shell nav (Cheat
  Sheet / Live Draft / Mock Draft / Config). Sits one shade darker than the main
  content area, with the active item lifted to the card surface color -- so
  "where am I" is answered by elevation, not just a text-weight change. Also
  gets a `primary`-colored left accent border on the active item -- the same
  idiom `PlayerRow` already uses for its own active/hover state (an
  always-reserved `border-l-2 border-transparent`, colored in on the relevant
  state), reused here rather than invented fresh so "this is the current
  thing" reads identically in both places. Elevation alone measured as too
  subtle against the near-black surface to register reliably on its own.

## Do's and Don'ts

- **Do** use the tier ramp only for tier badges. **Don't** reuse tier-1..tier-6
  for anything else (status, charts, buttons) -- the moment a blue means two
  different things, the ramp stops being readable as "better than."
- **Do** use `primary` (amber) for every actionable button/link. **Don't**
  introduce a second accent color for "important" actions -- if everything is
  emphasized, nothing is.
- **Do** keep `destructive` scoped to undo/danger actions only.
- **Don't** add a light theme or a `prefers-color-scheme` branch -- this system
  has exactly one mode, and every token is defined once, in `:root`, permanently.
- **Do** reserve gradients for a promotional/marketing surface, if one is ever
  added (none exist in-app today). **Don't** put a gradient fill on structural
  chrome -- cards, sidebar, buttons, the data grid. Every surface here reads as
  raised through the elevation/alpha steps in Colors, never through decoration.
- **Do** keep the player grid's rows tight (current `py-2` on `PlayerRow`).
  **Don't** loosen row padding to feel more spacious -- the grid's job is
  scanning 100+ ranked players in seconds during a live draft, not browsing a
  short list at leisure, and extra padding fights that goal directly.
- **Do** reach for a named Spacing role (`page-padding`, `section-gap`,
  `title-gap`, `header-gap`, `inline-gap`, `layout-gap`, `toolbar-padding`,
  `stack-gap`/`-loose`/`-tight`, `micro-gap`, ...) before picking a
  padding/gap/margin value. **Don't** pick a fresh Tailwind step for a job
  one of those roles already covers, and **don't** invent a new named role
  for a value that's only used once -- that's exactly how the app ended up
  with 40+ ungoverned spacing values in the first place.
- **Do** check the Typography primitive-mapping table before styling new UI
  text. **Don't** reach for a raw `text-sm`/`text-xs`/`text-base` when an
  existing token (`body-md`, `label-md`, `headline-sm`, ...) already fits --
  `Input`'s `text-base` is the one deliberate, documented exception.
