import { cn } from "@/lib/utils";

/**
 * One badge per tier, each a fully literal class string in a lookup table --
 * never `bg-tier-${tier}` interpolated. Tailwind v4 tree-shakes @theme
 * variables that no literal scanned class string references; see the
 * "never interpolate a class name" gotcha in .agent/instructions.md and
 * .agent/memory/lessons.md for what happens if this is done wrong.
 *
 * Tiers 1-4 sit on light-enough tier-ramp steps for dark text; tiers 5-6 sit
 * on darker steps and flip to light text -- both pairings chosen for WCAG AA
 * contrast in DESIGN.md, not by eye.
 */
const TIER_BADGE_CLASSES: Record<number, string> = {
  1: "bg-tier-1 text-background",
  2: "bg-tier-2 text-background",
  3: "bg-tier-3 text-background",
  4: "bg-tier-4 text-background",
  5: "bg-tier-5 text-foreground",
  6: "bg-tier-6 text-foreground",
};

export function TierBadge({ tier, className }: { tier: number; className?: string }) {
  // rankings.ts caps at 6 tiers by construction, but a defensive fallback
  // keeps this component from rendering an unstyled badge if that ever changes.
  const tierClasses = TIER_BADGE_CLASSES[tier] ?? TIER_BADGE_CLASSES[6];

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-base px-2 py-0.5 text-label-sm leading-label-sm font-label-sm tracking-label-sm",
        tierClasses,
        className,
      )}
    >
      TIER {tier}
    </span>
  );
}
