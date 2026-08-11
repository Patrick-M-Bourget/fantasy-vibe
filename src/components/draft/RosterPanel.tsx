import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Player, Position, RosterSlots } from "@/lib/types";

/** Named position slots that map 1:1 onto `Player.position` -- everything in `RosterSlots` except FLEX/BENCH. */
const NAMED_SLOT_KEYS: readonly Position[] = ["QB", "RB", "WR", "TE", "DST", "K"];

/** Positions eligible to fill a FLEX slot, per PRD.md/IMPLEMENTATION_PLAN.md. */
const FLEX_ELIGIBLE_POSITIONS: readonly Position[] = ["RB", "WR", "TE"];

const SLOT_DISPLAY_ORDER: { key: keyof RosterSlots; label: string }[] = [
  { key: "QB", label: "QB" },
  { key: "RB", label: "RB" },
  { key: "WR", label: "WR" },
  { key: "TE", label: "TE" },
  { key: "FLEX", label: "FLEX" },
  { key: "DST", label: "DST" },
  { key: "K", label: "K" },
  { key: "BENCH", label: "BENCH" },
];

export interface RosterSlotStatus {
  key: keyof RosterSlots;
  label: string;
  filled: number;
  capacity: number;
  players: Player[];
}

/**
 * Greedy roster-construction bucketing, reused unchanged by Phase 3's
 * RecommendationPanel need-check and its own RosterPanel usage (per
 * IMPLEMENTATION_PLAN.md). Walks `draftedIds` in draft order and, for each
 * player, fills a named position slot if there's room, else FLEX if
 * RB/WR/TE and FLEX has room, else BENCH. This is deliberately simple --
 * not optimal roster-construction assignment, just a reasonable greedy fill
 * matching how a real draft tracker would show progress.
 */
export function bucketRoster(
  draftedIds: string[],
  players: Player[],
  rosterSlots: RosterSlots,
): RosterSlotStatus[] {
  const playerById = new Map(players.map((p) => [p.id, p]));
  const buckets: Record<keyof RosterSlots, Player[]> = {
    QB: [],
    RB: [],
    WR: [],
    TE: [],
    FLEX: [],
    DST: [],
    K: [],
    BENCH: [],
  };

  for (const id of draftedIds) {
    const player = playerById.get(id);
    if (!player) continue; // drafted player not in the ranked list (e.g. stale/unknown id) -- skip gracefully

    const namedKey = player.position;
    if (NAMED_SLOT_KEYS.includes(namedKey) && buckets[namedKey].length < rosterSlots[namedKey]) {
      buckets[namedKey].push(player);
    } else if (
      FLEX_ELIGIBLE_POSITIONS.includes(namedKey) &&
      buckets.FLEX.length < rosterSlots.FLEX
    ) {
      buckets.FLEX.push(player);
    } else {
      buckets.BENCH.push(player); // may exceed configured bench capacity -- still shown for visibility
    }
  }

  return SLOT_DISPLAY_ORDER.map(({ key, label }) => ({
    key,
    label,
    filled: buckets[key].length,
    capacity: rosterSlots[key],
    players: buckets[key],
  }));
}

/**
 * Shows your roster's filled slots against `DraftConfig.rosterSlots` (FR2.3),
 * e.g. "RB: 2/2". Reused unchanged by Phase 3. `draftedIds` is your roster's
 * playerIds in draft order (a derived view over `picks`, not separately
 * tracked state -- see draftState.ts's `rosterIdsForTeamSlot`).
 */
export function RosterPanel({
  players,
  draftedIds,
  rosterSlots,
}: {
  players: Player[];
  draftedIds: string[];
  rosterSlots: RosterSlots;
}) {
  const buckets = useMemo(
    () => bucketRoster(draftedIds, players, rosterSlots),
    [draftedIds, players, rosterSlots],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your roster</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {buckets.map((bucket) => (
          <div key={bucket.key} className="space-y-0.5">
            <div className="flex items-baseline justify-between text-body-sm leading-body-sm">
              <span className="font-body-sm">{bucket.label}</span>
              <span className="text-muted-foreground">
                {bucket.filled}/{bucket.capacity}
              </span>
            </div>
            {bucket.capacity > 0 && (
              <p className="truncate text-body-sm leading-body-sm text-muted-foreground">
                {Array.from({ length: Math.max(bucket.capacity, bucket.filled) }, (_, i) => {
                  const player = bucket.players[i];
                  return player ? player.name : "--";
                }).join(", ")}
              </p>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
