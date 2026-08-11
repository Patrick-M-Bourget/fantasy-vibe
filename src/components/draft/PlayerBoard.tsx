import { useMemo, useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TierBadge } from "@/components/draft/TierBadge";
import { PlayerRow, PlayerRowHeader } from "@/components/draft/PlayerRow";
import type { Player, Position } from "@/lib/types";

const POSITION_FILTERS: readonly (Position | "ALL")[] = ["ALL", "QB", "RB", "WR", "TE", "DST", "K"];

function groupByTier(players: Player[]): { tier: number; players: Player[] }[] {
  const groups = new Map<number, Player[]>();
  for (const player of players) {
    const group = groups.get(player.tier);
    if (group) {
      group.push(player);
    } else {
      groups.set(player.tier, [player]);
    }
  }
  // `players` is already sorted best-to-worst by rankings.ts, so tiers appear
  // in that same order as they're first encountered -- no re-sort needed.
  return [...groups.entries()].map(([tier, tierPlayers]) => ({ tier, players: tierPlayers }));
}

/**
 * The ONE implementation of "show players in tiers" -- per DESIGN.md/
 * IMPLEMENTATION_PLAN.md, Cheat Sheet, Live Draft, and Mock Draft's your-turn
 * view all render this with different `players`/`onSelect` props. Never fork
 * this into three similar-but-different lists.
 *
 * `players` is assumed already ranked/tiered (rankings.ts's output, sorted
 * best-to-worst) -- this component only filters by position and groups the
 * existing tier assignments into sections; it does not re-rank or re-tier.
 */
export function PlayerBoard({
  players,
  onSelect,
}: {
  players: Player[];
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in the stateless Cheat Sheet. */
  onSelect?: (player: Player) => void;
}) {
  const [positionFilter, setPositionFilter] = useState<Position | "ALL">("ALL");

  const filtered = useMemo(
    () =>
      positionFilter === "ALL" ? players : players.filter((p) => p.position === positionFilter),
    [players, positionFilter],
  );

  const tierGroups = useMemo(() => groupByTier(filtered), [filtered]);

  return (
    <div className="space-y-4">
      <Tabs value={positionFilter} onValueChange={(v) => setPositionFilter(v as Position | "ALL")}>
        <TabsList>
          {POSITION_FILTERS.map((position) => (
            <TabsTrigger key={position} value={position}>
              {position === "ALL" ? "All" : position}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {tierGroups.length === 0 ? (
        <p className="text-body-sm leading-body-sm text-muted-foreground">No players to show.</p>
      ) : (
        <div>
          <PlayerRowHeader />
          <div className="space-y-6 pt-2">
            {tierGroups.map(({ tier, players: tierPlayers }) => (
              <section key={tier} className="space-y-1">
                <div className="flex items-center gap-2 border-b pb-1.5">
                  <TierBadge tier={tier} />
                  <span className="text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
                    {tierPlayers.length} player{tierPlayers.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div>
                  {tierPlayers.map((player) => (
                    <PlayerRow key={player.id} player={player} onSelect={onSelect} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
