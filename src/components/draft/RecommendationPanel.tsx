import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { bucketRoster } from "@/components/draft/RosterPanel";
import type { DraftConfig, Player, Position } from "@/lib/types";

/** Positions eligible to fill a FLEX slot -- kept in sync with RosterPanel's bucketing. */
const FLEX_ELIGIBLE_POSITIONS: readonly Position[] = ["RB", "WR", "TE"];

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
 *   counting bench).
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
  const bestAtNeed = available.find((p) => needed.has(p.position)) ?? null;

  return { bestValue, bestAtNeed };
}

function RecommendationLine({ label, player }: { label: string; player: Player | null }) {
  return (
    <div className="space-y-0.5">
      <p className="text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
        {label}
      </p>
      <p className="text-body-sm leading-body-sm">
        {player ? `${player.name} -- ${player.position} ${player.team}` : "--"}
      </p>
    </div>
  );
}

/**
 * "Best value available" and "best value at a position you still need"
 * (FR2.4), per PRD.md's two-line wireframe. Reused unchanged by Phase 3.
 */
export function RecommendationPanel({
  players,
  draftedIds,
  yourRosterIds,
  config,
}: {
  players: Player[];
  draftedIds: string[];
  yourRosterIds: string[];
  config: DraftConfig;
}) {
  const { bestValue, bestAtNeed } = useMemo(
    () => getRecommendations(players, draftedIds, yourRosterIds, config),
    [players, draftedIds, yourRosterIds, config],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recommended</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <RecommendationLine label="Best value" player={bestValue} />
        <RecommendationLine label="Best at need" player={bestAtNeed} />
      </CardContent>
    </Card>
  );
}
