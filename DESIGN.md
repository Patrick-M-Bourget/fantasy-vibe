---
version: alpha
name: fantasy-vibe
description: Dark-only design system for a personal fantasy football draft assistant, restyled toward the restrained, near-black, one-accent look of Wealthsimple's dark mode. Dense, data-forward, built to be scanned fast during a live draft -- now with less decoration, not more.
omitted:
  - section: spacing
    reason: Uses Tailwind v4's default 4px base spacing scale unmodified -- no custom spacing tokens needed.
colors:
  background: "#000000"
  foreground: "#ffffff"
  card: "#141414"
  card-foreground: "#ffffff"
  popover: "#242424"
  popover-foreground: "#ffffff"
  primary: "#ff3d84"
  primary-foreground: "#0d0d0d"
  secondary: "#1a1a1a"
  secondary-foreground: "#fafafa"
  muted: "#0a0a0a"
  muted-foreground: "#9a9a9a"
  accent: "#1f1f1f"
  accent-foreground: "#fafafa"
  destructive: "#cc3a24"
  destructive-foreground: "#fafafa"
  border: "rgba(255,255,255,0.08)"
  input: "rgba(255,255,255,0.14)"
  ring: "#ff3d84"
  chart-1: "#ff3d84"
  chart-2: "#6f9ed1"
  chart-3: "#3da35a"
  chart-4: "#c9a227"
  chart-5: "#8a8a8a"
  sidebar: "#000000"
  sidebar-foreground: "#9a9a9a"
  sidebar-primary: "#ff3d84"
  sidebar-primary-foreground: "#0d0d0d"
  sidebar-accent: "#141414"
  sidebar-accent-foreground: "#fafafa"
  sidebar-border: "rgba(255,255,255,0.08)"
  sidebar-ring: "#ff3d84"
  tier-1: "#c7d9ee"
  tier-2: "#a9c3e3"
  tier-3: "#86a9d6"
  tier-4: "#5c8ac4"
  tier-5: "#3d6aa3"
  tier-6: "#274a78"
typography:
  display-lg:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: "34px"
    letterSpacing: "-0.02em"
  headline-md:
    fontFamily: "Geist Variable, Inter, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: "24px"
    letterSpacing: "-0.005em"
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
  base: "12px"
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

This revision restyles the system toward the look of Wealthsimple's dark mode --
a genuinely near-black (not "dark gray") surface, almost no color anywhere except
one sharp accent used sparingly, no glass/blur/glow, and bold, tightly-tracked
numerals doing the visual work that decoration used to do. Read as a set of
principles rather than a literal asset rip (the exact hex values here are an
homage inspired by that product's mood, not extracted from it): **restraint is
the brand.** A screen that looks "too plain" is closer to correct than one that
looks "designed."

## Colors

The palette is near-pure black with exactly two colored roles -- a signature pink
accent used sparingly, and a true red reserved for destructive actions -- plus a
single-hue blue ramp for ordinal tier data. Nothing else in the system carries
color; every other surface is a step of neutral gray.

- **Background (#000000):** True black, not off-black. Wealthsimple's dark mode
  reads as close to OLED black rather than the "dark gray" most apps settle for,
  and that absence of color is what makes the one accent that does appear feel
  deliberate instead of decorative.
- **Elevation is four flat gray steps, not glass.** `background` (#000000) →
  `muted` (#0a0a0a, barely-lifted insets) → `card`/`secondary` (#141414/#1a1a19,
  raised content surfaces) → `accent` (#1f1f1f, hover/emphasis) → `popover`
  (#242424, the lightest chrome, reserved for content that floats above
  everything else, like an open `Select`). Each step is a **solid** color, not an
  alpha tint. See "Elevation & Depth" below for why this replaces the previous
  glassmorphism treatment.
- **Primary (#ff3d84):** A magenta-leaning pink, the one spot of saturated color
  in the whole system -- evoking Wealthsimple's signature brand pink without
  claiming to reproduce their exact trademarked value. Used for the single most
  important actionable element on a screen (the primary CTA, the active nav
  item, the focus ring) -- not for every button. The previous system used its
  accent (amber) on every actionable element; this system deliberately narrows
  that to make the accent mean something when it appears. See "Do's and Don'ts."
- **Destructive (#cc3a24):** A true red, reserved for undo/danger actions (e.g.
  "undo last pick"). Chosen ~30° away in hue from `primary` on purpose -- pink
  and red sit close together in color space by nature, and a magenta-pink brand
  accent risks being confused with a danger-red if they're allowed to drift
  hue-adjacent. Verified via contrast + hue-distance check, not picked by eye:
  `primary` is 5.8:1 against its foreground, `destructive` is 4.8:1 against
  its foreground, ~30° apart in hue.
- **Tier badges (tier-1 .. tier-6):** Unchanged in role and validated the same
  way as before (monotonic lightness, minimum step gap, ordinal-ramp check via
  the `dataviz` skill's validator -- all four checks pass at the new background).
  Kept in the cool-blue family, far from both `primary` (pink) and `destructive`
  (red) in hue, so "this is clickable/urgent" and "this is ranked data" never
  read as the same signal. Tiers 1-4 pair with dark text, tiers 5-6 with light
  text -- the split is unchanged, and both ends re-verified at 4.5:1+ (WCAG AA)
  against their paired text color.
- **Muted foreground (#9a9a9a):** A true neutral gray, not warm-tinted. The
  previous palette's `muted-foreground` (#c3c2b7) leaned warm to sit near the
  amber primary; with primary now a cool-leaning pink and the system otherwise
  monochrome, secondary text reads as plain gray instead of tinted toward any
  one hue.

## Typography

Geist Variable throughout -- unchanged from the previous system and kept
deliberately. It's already a clean, modern grotesk close in spirit to the
grotesque-family sans Wealthsimple-style products use, so adopting that mood
needed no new font dependency. The six role-based sizes are unchanged
(`display-lg`, `headline-md`, `body-md`/`body-sm`, `label-md`/`label-sm`), with
one tweak: `display-lg` moves from 600 to **700 weight** and from -0.01em to
**-0.02em** tracking -- bolder and tighter, the "confident big number" treatment
Wealthsimple-style dashboards use for the figure that matters most on a screen
(here: things like a player's projected points or a roster's total value).

## Elevation & Depth

The previous system used semi-transparent surfaces (`card`/`popover`/`sidebar`
at partial alpha) plus `backdrop-filter: blur()` to read as frosted glass.
This system removes glass entirely: every surface token is now a **solid**
color, and elevation is communicated by (1) which flat gray step a surface sits
on, per the ladder in "Colors" above, and (2) a 1px hairline border
(`border`/`sidebar-border`, `rgba(255,255,255,0.08)`) rather than a shadow or a
blur. This is a closer match to how Wealthsimple's own dark surfaces separate
from each other -- flat, quiet, borders doing the work -- and it's also cheaper:
no compositor blur cost, and no glass surface competing for attention with the
data it's supposed to be presenting. `card`, `popover`, `sidebar`, and
`sidebar-inner`/`select-content`/`sheet-content` should drop their
`backdrop-filter: blur()` override in `index.css` when this token set is
applied to code -- flagged here for the implementation pass, not done in this
token-only revision.

## Shapes

Base radius moves from 10px to **12px** -- still restrained, but a touch softer,
matching the moderately-rounded (not pill, not sharp) corners on Wealthsimple's
cards and panels. The derived scale (`sm`/`md`/`lg`/`xl` at 0.6x/0.8x/1x/1.4x
the base) is unchanged, so this is a single-number change that keeps every
corner in the system proportional.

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
  Sheet / Live Draft / Mock Draft / Config). Now flush black (`#000000`, same as
  `background`) rather than a distinct dark tone -- Wealthsimple's own chrome
  reads as part of the same black canvas, not a separate panel -- and is
  distinguished from the page purely by its `sidebar-border` hairline. The
  active item still lifts to the `card` surface color, so "where am I" is
  answered by elevation, not just a text-weight change.

## Do's and Don'ts

- **Do** use the tier ramp only for tier badges. **Don't** reuse tier-1..tier-6
  for anything else (status, charts, buttons) -- the moment a blue means two
  different things, the ramp stops being readable as "better than."
- **Do** treat `primary` (pink) as scarce. Reserve it for the one most important
  action on a given screen (the primary CTA, the active nav item, a focus ring)
  rather than every button -- this is the biggest philosophical change from the
  previous amber system, which used its accent on every actionable element.
  Secondary and tertiary actions should read as neutral gray (`secondary`,
  `accent`, or an outline/ghost style), not a dimmer version of `primary`.
  **Don't** introduce a second accent color for "important" actions -- if
  everything is emphasized, nothing is.
- **Do** keep `destructive` scoped to undo/danger actions only, and keep it
  hue-distinct from `primary` (see "Colors") -- don't let a future accent
  change drift the two closer together without re-checking hue distance.
- **Do** keep every elevated surface a solid color with a hairline border.
  **Don't** reintroduce alpha transparency or `backdrop-filter: blur()` on any
  surface -- the whole point of this revision is that flat, high-contrast
  quiet reads as premium here, not glass.
- **Don't** add a light theme or a `prefers-color-scheme` branch -- this system
  has exactly one mode, and every token is defined once, in `:root`, permanently.
