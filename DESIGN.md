---
version: alpha
name: fantasy-vibe
description: Dark-only design system for a personal fantasy football draft assistant. Dense, data-forward, built to be scanned fast during a live draft.
omitted:
  - section: spacing
    reason: Uses Tailwind v4's default 4px base spacing scale unmodified -- no custom spacing tokens needed.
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
  border: "rgba(255,255,255,0.10)"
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
  sidebar-border: "rgba(255,255,255,0.10)"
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
  system -- shadows barely register on a near-black page anyway.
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
- **Tier badges (tier-1 .. tier-6):** A single-hue sequential blue ramp, lightest
  to darkest, tier 1 to tier 6 -- validated as an ordinal ramp (monotonic
  lightness, minimum step gap, light end clear of the surface) rather than picked
  by eye. Tier 1 is the most vivid and draws the eye first; tier 6 is the dimmest,
  receding toward the background, since replacement-level players deserve the
  least visual attention on a board that's read at a glance. This is intentionally
  _not_ a categorical rainbow (one color per tier, arbitrary hues) -- tiers are
  ordered data, and only a sequential ramp actually encodes "better than."

## Typography

Geist Variable throughout -- no serif or display face. Six role-based sizes cover
everything: `display-lg` for page/section titles, `headline-md` for panel headers
(Your Roster, Recommended), `body-md`/`body-sm` for player rows and general
copy (`body-sm` is the default for dense tables -- more rows visible without
feeling cramped), and `label-md`/`label-sm` for badges, pills, and metadata
(`label-sm` is what tier badges use).

## Shapes

A single base radius (10px) drives every rounded corner via a derived scale
(`sm`/`md`/`lg`/`xl` at 0.6x/0.8x/1x/1.4x the base) so corners stay consistent
without individually tuning each component. Soft enough to feel approachable,
restrained enough not to compete with the data.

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
  "where am I" is answered by elevation, not just a text-weight change.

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
