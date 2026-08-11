import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TierBadge } from "@/components/draft/TierBadge";
import { PlayerRow, PlayerRowHeader } from "@/components/draft/PlayerRow";
import type { SortColumn, SortDirection } from "@/components/draft/PlayerRow";
import type { Recommendations } from "@/components/draft/RecommendationPanel";
import type { Player, Position } from "@/lib/types";

/** Default direction for a freshly-clicked column -- "best/earliest first" for numeric columns, A-Z for text ones. */
const DEFAULT_SORT_DIRECTION: Record<SortColumn, SortDirection> = {
  POS: "asc",
  PLAYER: "asc",
  PPG: "desc",
  ADP: "asc",
  TEAM: "asc",
  BYE: "asc",
};

const POSITION_FILTERS: readonly (Position | "ALL")[] = ["ALL", "QB", "RB", "WR", "TE", "DST", "K"];

/**
 * Pure, exported for direct unit testing (PlayerBoard.test.ts) rather than a
 * DOM-render test -- matches this repo's existing pattern of testing filter/
 * sort logic as plain functions (see rankings.test.ts, draftState.test.ts).
 * Both filters combine with AND: a position tab and a name search narrow the
 * same result set together, not independently.
 */
export function filterPlayers(
  players: Player[],
  positionFilter: Position | "ALL",
  nameQuery: string,
): Player[] {
  const query = nameQuery.trim().toLowerCase();
  return players.filter(
    (p) =>
      (positionFilter === "ALL" || p.position === positionFilter) &&
      (query === "" || p.name.toLowerCase().includes(query)),
  );
}

/**
 * Pure, exported for direct unit testing. Collapses `getRecommendations`'s
 * output into the single label a row shows, handling the case where one
 * player is both recommendations at once (rather than showing two
 * overlapping badges) -- Live Draft only, `recommendations` is undefined on
 * the stateless Cheat Sheet.
 */
export function highlightLabelFor(
  playerId: string,
  recommendations: Recommendations | undefined,
): string | null {
  if (!recommendations) return null;
  const isBestValue = recommendations.bestValue?.id === playerId;
  const isBestAtNeed = recommendations.bestAtNeed?.id === playerId;
  if (isBestValue && isBestAtNeed) return "Best value & need";
  if (isBestValue) return "Best value";
  if (isBestAtNeed) return "Best at need";
  return null;
}

/** Nulls ("--" in the table) always sort last, regardless of asc/desc -- an unknown value is never "the best" or "the worst," just absent. */
function compareNullableNumber(a: number | null, b: number | null, sign: number): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return sign * (a - b);
}

/**
 * Pure, exported for direct unit testing. Sorts a list of players by one
 * column -- PlayerBoard applies this WITHIN each tier group (see the
 * sortedTierGroups memo below), not to the flat pre-tier list, so tier
 * sections stay the primary "how good is this player" signal and a column
 * sort only reorders players inside each tier.
 */
export function sortPlayers(
  players: Player[],
  column: SortColumn,
  direction: SortDirection,
): Player[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...players].sort((a, b) => {
    switch (column) {
      case "POS":
        return sign * a.position.localeCompare(b.position);
      case "PLAYER":
        return sign * a.name.localeCompare(b.name);
      case "TEAM":
        return sign * a.team.localeCompare(b.team);
      case "PPG":
        return compareNullableNumber(a.pointsPerGame, b.pointsPerGame, sign);
      case "ADP":
        return compareNullableNumber(a.adpValue, b.adpValue, sign);
      case "BYE":
        return compareNullableNumber(a.byeWeek, b.byeWeek, sign);
    }
  });
}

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
  recommendations,
}: {
  players: Player[];
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in the stateless Cheat Sheet. */
  onSelect?: (player: Player) => void;
  /** Live Draft only -- highlights the best-value/best-at-need rows. Undefined on the stateless Cheat Sheet. */
  recommendations?: Recommendations;
}) {
  const [positionFilter, setPositionFilter] = useState<Position | "ALL">("ALL");
  const [nameQuery, setNameQuery] = useState("");
  const [sortColumn, setSortColumn] = useState<SortColumn>("PPG");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  const handleSort = (column: SortColumn) => {
    if (column === sortColumn) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection(DEFAULT_SORT_DIRECTION[column]);
    }
  };

  const filtered = useMemo(
    () => filterPlayers(players, positionFilter, nameQuery),
    [players, positionFilter, nameQuery],
  );

  const tierGroups = useMemo(() => groupByTier(filtered), [filtered]);

  // Sort applies WITHIN each tier -- tier order/membership (from rankings.ts)
  // never changes, a column sort just reorders players inside each section.
  const sortedTierGroups = useMemo(
    () =>
      tierGroups.map((group) => ({
        ...group,
        players: sortPlayers(group.players, sortColumn, sortDirection),
      })),
    [tierGroups, sortColumn, sortDirection],
  );

  return (
    <div className="space-y-4">
      {/*
       * Filter tabs + column header stick together as one unit -- see
       * PlayerRowHeader's comment for why neither can be independently
       * `sticky` here. bg-background keeps scrolled tier sections from
       * showing through once this is pinned.
       */}
      <div className="sticky top-0 z-10 space-y-2 bg-background pt-4 pb-2">
        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="text"
            placeholder="Search players..."
            value={nameQuery}
            onChange={(e) => setNameQuery(e.target.value)}
            className="max-w-64"
            aria-label="Search players by name"
          />
          <Tabs
            value={positionFilter}
            onValueChange={(v) => setPositionFilter(v as Position | "ALL")}
          >
            <TabsList>
              {POSITION_FILTERS.map((position) => (
                <TabsTrigger key={position} value={position}>
                  {position === "ALL" ? "All" : position}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        {tierGroups.length > 0 && (
          <PlayerRowHeader
            sortColumn={sortColumn}
            sortDirection={sortDirection}
            onSort={handleSort}
          />
        )}
      </div>

      {sortedTierGroups.length === 0 ? (
        <p className="text-body-sm leading-body-sm text-muted-foreground">
          {nameQuery.trim() !== ""
            ? `No players match "${nameQuery.trim()}".`
            : "No players to show."}
        </p>
      ) : (
        <div className="space-y-6 pt-2">
          {sortedTierGroups.map(({ tier, players: tierPlayers }) => (
            <section key={tier} className="space-y-1">
              <div className="flex items-center gap-2 border-b pb-1.5">
                <TierBadge tier={tier} />
                <span className="text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
                  {tierPlayers.length} player{tierPlayers.length === 1 ? "" : "s"}
                </span>
              </div>
              <div>
                {tierPlayers.map((player) => (
                  <PlayerRow
                    key={player.id}
                    player={player}
                    onSelect={onSelect}
                    highlightLabel={highlightLabelFor(player.id, recommendations)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
