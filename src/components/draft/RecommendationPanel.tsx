import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { bucketRoster } from "@/components/draft/RosterPanel";
import type { DraftConfig, Player, Position } from "@/lib/types";
import { FLEX_ELIGIBLE_POSITIONS } from "@/lib/types";

/**
 * Real draft strategy waits on DST/K until literally the last picks of the
 * draft, regardless of how good either looks -- rankings.ts deliberately
 * excludes them from VORP entirely (year-over-year defensive/kicking stats
 * aren't predictive enough to compete with skill-position VORP; giving them
 * a real VORP was tried and reverted after it made a stress-tested bot draft
 * a defense in round 2 -- see rankings.ts's STATS_ELIGIBLE_POSITIONS comment
 * and IMPLEMENTATION_PLAN.md). So `bestAtNeed` treats DST/K as a strictly
 * lower tier of need than any skill position, only recommended once every
 * skill-position starting slot is filled AND bench is full too (see
 * `benchIsFull` below) -- not just once starting slots are full. Without the
 * bench check, DST/K could get recommended many rounds before the real
 * "final two rounds" rule, while bench (handcuffs/upside stashes) still had
 * open room -- the actual bug a real draft surfaced this session.
 */
const LOW_PRIORITY_POSITIONS: readonly Position[] = ["DST", "K"];

/**
 * Positions where the roster still has room in a *starting* slot -- named
 * slots or FLEX, never BENCH (per PRD.md's two-line wireframe: "best value at
 * a position you still need" means a starting-slot need, not a bench spot).
 */
function neededPositions(
  draftedIds: string[],
  players: Player[],
  rosterSlots: DraftConfig["rosterSlots"],
): Set<Position> {
  const buckets = bucketRoster(draftedIds, players, rosterSlots);
  const needed = new Set<Position>();

  for (const bucket of buckets) {
    if (bucket.key === "BENCH" || bucket.filled >= bucket.capacity) continue;
    if (bucket.key === "FLEX") {
      for (const position of FLEX_ELIGIBLE_POSITIONS) needed.add(position);
    } else {
      needed.add(bucket.key);
    }
  }

  return needed;
}

/**
 * Whether bench is at (or past) its configured capacity. Bench-capacity-0
 * leagues trivially return true immediately, preserving the old behavior
 * for that edge case (no bench to wait for). This is mathematically
 * equivalent to simulator.ts's `openRequiredSlots`-based "no picks left to
 * spare" check (picksRemaining <= requiredSlotsOpen reduces to exactly
 * "bench is full") -- not a second, independently-drifting rule.
 */
function benchIsFull(
  draftedIds: string[],
  players: Player[],
  rosterSlots: DraftConfig["rosterSlots"],
): boolean {
  const buckets = bucketRoster(draftedIds, players, rosterSlots);
  const bench = buckets.find((bucket) => bucket.key === "BENCH")!;
  return bench.filled >= bench.capacity;
}

/**
 * Picks the best DST/K once you're actually in the DST/K-drafting window
 * (`benchFull` gate above already handled). `available` is valueScore-
 * sorted, which for DST/K is 100% ADP -- used here only to decide WHICH
 * position (DST vs K) comes first, matching real strategy's "DST before K"
 * convention (already reflected in ADP; see LOW_PRIORITY_POSITIONS' doc
 * comment for why DST/K don't get a real VORP to drive this instead).
 * WITHIN that position, prefers real per-game production over ADP -- ADP's
 * crowd wisdom is specifically unreliable for DST/K (see the same comment),
 * but a real sack/turnover/points-allowed or kicking history is a genuine,
 * if imperfect, signal once you've already decided "it's this position's
 * turn." Falls back to ADP order when nobody in that position has any
 * history yet (e.g. a slate of relocated/renamed DSTs or new kickers).
 */
function bestAtLowPriorityNeed(available: Player[], lowPriorityNeeded: Set<Position>): Player | null {
  const firstEligiblePosition = available.find((p) => lowPriorityNeeded.has(p.position))?.position;
  if (!firstEligiblePosition) return null;

  const withinPosition = available.filter((p) => p.position === firstEligiblePosition);
  return withinPosition.reduce((best, candidate) =>
    (candidate.pointsPerGame ?? -Infinity) > (best.pointsPerGame ?? -Infinity) ? candidate : best,
  );
}

export interface Recommendations {
  bestValue: Player | null;
  bestAtNeed: Player | null;
}

/**
 * FR2.4's single valuation function -- Phase 3's AI opponents call this
 * directly (FR3.1), not a parallel implementation. `players` is assumed
 * already ranked/sorted best-to-worst by `valueScore` (rankings.ts's output),
 * so "best" is just "first in list order" once undrafted/needed filters
 * apply.
 *
 * - `bestValue`: the single highest-`valueScore` player nobody has drafted.
 * - `bestAtNeed`: for a skill-position need, the highest-`valueScore`
 *   undrafted player at a position where `yourRosterIds`' roster still has
 *   an open starting slot (not counting bench). DST/K take priority only
 *   once bench is full too (see LOW_PRIORITY_POSITIONS/benchIsFull) and, once
 *   eligible, are chosen by real per-game production within whichever
 *   position ADP ranks first -- not by `valueScore` -- see
 *   `bestAtLowPriorityNeed`'s doc comment for why.
 */
export function getRecommendations(
  players: Player[],
  draftedIds: string[] | ReadonlySet<string>,
  yourRosterIds: string[],
  config: DraftConfig,
): Recommendations {
  const draftedSet = draftedIds instanceof Set ? draftedIds : new Set(draftedIds);
  const available = players.filter((p) => !draftedSet.has(p.id));
  const bestValue = available[0] ?? null;

  const needed = neededPositions(yourRosterIds, players, config.rosterSlots);
  const skillNeeded = new Set(
    [...needed].filter((position) => !LOW_PRIORITY_POSITIONS.includes(position)),
  );
  const lowPriorityNeeded = new Set(
    [...needed].filter((position) => LOW_PRIORITY_POSITIONS.includes(position)),
  );
  const benchFull = benchIsFull(yourRosterIds, players, config.rosterSlots);
  const bestAtNeed =
    available.find((p) => skillNeeded.has(p.position)) ??
    (benchFull ? bestAtLowPriorityNeed(available, lowPriorityNeeded) : null) ??
    null;

  return { bestValue, bestAtNeed };
}

function RecommendationLine({
  label,
  player,
  onSelect,
  disabled = false,
}: {
  label: string;
  player: Player | null;
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in a stateless context (e.g. LibraryView's gallery). */
  onSelect?: (player: Player) => void;
  /** No roster room left for `player.position` (see RosterPanel's `blockedPositions`) -- the button stays visible but can't be used, same as a disabled PlayerRow. */
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="space-y-0.5">
        <p className="text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
          {label}
        </p>
        <p className="text-body-sm leading-body-sm">
          {player ? `${player.name} -- ${player.position} ${player.team}` : "--"}
        </p>
      </div>
      {onSelect && player && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onSelect(player)}
          disabled={disabled}
        >
          {disabled ? "Roster full" : "Pick"}
        </Button>
      )}
    </div>
  );
}

/**
 * "Best value available" and "best value at a position you still need"
 * (FR2.4), per PRD.md's two-line wireframe. Reused unchanged by Phase 3.
 *
 * `recommendations` is computed once by the caller (via `getRecommendations`
 * above) rather than internally here, so Live Draft can reuse the exact same
 * computed object for both these two lines and PlayerBoard's row-highlighting
 * -- one computation, not two independently-run calls that could drift.
 */
export function RecommendationPanel({
  recommendations,
  onSelect,
  blockedPositions,
}: {
  recommendations: Recommendations;
  /** Lets each line's "Pick" button mark that player as drafted directly, without finding them in the table. */
  onSelect?: (player: Player) => void;
  /** Positions with no roster room left for the relevant team (see RosterPanel's `blockedPositions`). A recommended player can still land here -- `bestValue` in particular is position-blind. */
  blockedPositions?: Set<Position>;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recommended</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <RecommendationLine
          label="Best value"
          player={recommendations.bestValue}
          onSelect={onSelect}
          disabled={
            !!recommendations.bestValue && (blockedPositions?.has(recommendations.bestValue.position) ?? false)
          }
        />
        <RecommendationLine
          label="Best at need"
          player={recommendations.bestAtNeed}
          onSelect={onSelect}
          disabled={
            !!recommendations.bestAtNeed && (blockedPositions?.has(recommendations.bestAtNeed.position) ?? false)
          }
        />
      </CardContent>
    </Card>
  );
}
