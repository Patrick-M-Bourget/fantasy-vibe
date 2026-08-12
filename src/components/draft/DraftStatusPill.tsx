import { cn } from "@/lib/utils";

/**
 * Shared "Round X, Pick Y -- on the clock: Team Z" status indicator, rendered
 * next to the page title on both Live Draft and Mock Draft -- previously two
 * different treatments (Live Draft: plain muted text; Mock Draft: a bordered
 * pill positioned next to its reset button instead of the title). One
 * component, one position (beside the h1), one look.
 *
 * "(you)" is styled in `primary` rather than the surrounding muted color --
 * DESIGN.md reserves primary for actionable moments, and "it's your turn" is
 * the one moment per pick where the user actually needs to act on this
 * screen, so it earns the same accent as a button rather than blending into
 * routine status text.
 *
 * `isYourTurn` also gets `border-primary bg-primary/10` -- the exact
 * PlayerRow highlighted-row idiom, reused rather than invented -- plus the
 * `pulse-ring` animation (see DESIGN.md's Motion section for why this is the
 * one deliberate exception to "no ambient motion"). The static color change
 * carries the signal on its own (a paused frame, a screen reader, or
 * `prefers-reduced-motion` all still communicate "your turn" without it),
 * the pulse is emphasis on top, not the only signal.
 */
export function DraftStatusPill({
  round,
  pick,
  onTheClock,
  isYourTurn,
}: {
  round: number;
  pick: number;
  onTheClock: number;
  isYourTurn: boolean;
}) {
  return (
    <p
      className={cn(
        "rounded-lg border bg-card px-3 py-1.5 text-body-sm leading-body-sm text-muted-foreground",
        isYourTurn && "pulse-ring border-primary bg-primary/10",
      )}
    >
      Round {round}, Pick {pick} -- on the clock: Team {onTheClock}
      {isYourTurn && <span className="font-label-md text-primary"> (you)</span>}
    </p>
  );
}
