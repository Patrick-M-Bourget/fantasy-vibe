import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { bucketRoster } from "@/components/draft/RosterPanel";
import type { DraftConfig, Player, Position } from "@/lib/types";

/** Positions eligible to fill a FLEX slot -- kept in sync with RosterPanel's bucketing. */
const FLEX_ELIGIBLE_POSITIONS: readonly Position[] = ["RB", "WR", "TE"];

/**
 * DST/K never get a real VORP (rankings.ts has no scoring formula or stat
 * inputs for either yet, so their valueScore is 100% ADP z-score) -- that
 * score isn't discounted for position the way VORP discounts skill
 * positions against a replacement baseline, so a decent-ADP DST/K can
 * outscore a genuinely-needed skill player in raw valueScore terms even
 * though real draft strategy never takes either that early. `bestAtNeed`
 * treats these as a strictly lower tier of need than any skill position --
 * only recommended once every skill-position starting slot is filled.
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
 * - `bestAtNeed`: the highest-`valueScore` undrafted player at a position
 *   where `yourRosterIds`' roster still has an open starting slot (not
 *   counting bench) -- skill positions (QB/RB/WR/TE/FLEX) take priority over
 *   DST/K even when both are open needs; see LOW_PRIORITY_POSITIONS.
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
  const bestAtNeed =
    available.find((p) => skillNeeded.has(p.position)) ??
    available.find((p) => lowPriorityNeeded.has(p.position)) ??
    null;

  return { bestValue, bestAtNeed };
}

function RecommendationLine({
  label,
  player,
  onSelect,
}: {
  label: string;
  player: Player | null;
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in a stateless context (e.g. LibraryView's gallery). */
  onSelect?: (player: Player) => void;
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
        <Button type="button" size="sm" variant="outline" onClick={() => onSelect(player)}>
          Pick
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
}: {
  recommendations: Recommendations;
  /** Lets each line's "Pick" button mark that player as drafted directly, without finding them in the table. */
  onSelect?: (player: Player) => void;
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
        />
        <RecommendationLine
          label="Best at need"
          player={recommendations.bestAtNeed}
          onSelect={onSelect}
        />
      </CardContent>
    </Card>
  );
}
