import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TierBadge } from "@/components/draft/TierBadge";
import { PlayerRow, PlayerRowHeader, SORTABLE_COLUMNS } from "@/components/draft/PlayerRow";
import type { SortColumn, SortDirection } from "@/components/draft/PlayerRow";
import type { Recommendations } from "@/components/draft/RecommendationPanel";
import type { Player, Position } from "@/lib/types";

/** Default direction for a freshly-clicked column -- "best/earliest first" for numeric columns, A-Z for text ones. */
const DEFAULT_SORT_DIRECTION: Record<SortColumn, SortDirection> = {
  POS: "asc",
  PLAYER: "asc",
  PPG: "desc",
  PROJ: "desc",
  ADP: "asc",
  TEAM: "asc",
  BYE: "asc",
};

/**
 * The position-tabs row's value type -- `Position | "ALL"` plus "STARRED", a
 * filter-only pseudo-position (never a real player position, so it's kept
 * out of `Position` itself -- that type also drives `RosterSlots`/
 * `FLEX_ELIGIBLE_POSITIONS`/scoring, none of which "starred" means anything
 * to). Mutually exclusive with every other tab, same single-select `Tabs`
 * widget as the rest -- selecting "Star" shows starred players of ANY
 * position, not starred-players-within-whatever-position-was-selected.
 */
export type PositionFilterValue = Position | "ALL" | "STARRED";

const POSITION_FILTERS: readonly PositionFilterValue[] = [
  "ALL",
  "QB",
  "RB",
  "WR",
  "TE",
  "DST",
  "K",
  "STARRED",
];

/**
 * Pure, exported for direct unit testing (PlayerBoard.test.ts) rather than a
 * DOM-render test -- matches this repo's existing pattern of testing filter/
 * sort logic as plain functions (see rankings.test.ts, draftState.test.ts).
 * All three filters combine with AND: the position tab, a name search, and
 * (when "STARRED" is the active tab) having any rating at all narrow the
 * same result set together, not independently. `ratings` comes from
 * `usePlayerRatings()` (playerRatings.ts) -- any rating 1-4 counts, there's
 * no minimum-star threshold in v1.
 */
export function filterPlayers(
  players: Player[],
  positionFilter: PositionFilterValue,
  nameQuery: string,
  ratings: Record<string, number>,
): Player[] {
  const query = nameQuery.trim().toLowerCase();
  return players.filter((p) => {
    const matchesFilter =
      positionFilter === "ALL"
        ? true
        : positionFilter === "STARRED"
          ? (ratings[p.id] ?? 0) > 0
          : p.position === positionFilter;
    return matchesFilter && (query === "" || p.name.toLowerCase().includes(query));
  });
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
      case "PROJ":
        return compareNullableNumber(a.projectedPoints, b.projectedPoints, sign);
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

export interface PlayerBoardState {
  nameQuery: string;
  setNameQuery: (value: string) => void;
  positionFilter: PositionFilterValue;
  setPositionFilter: (value: PositionFilterValue) => void;
  sortColumn: SortColumn;
  sortDirection: SortDirection;
  onSort: (column: SortColumn) => void;
  /** Filtered, tiered, and sorted-within-tier -- the final display order. */
  tierGroups: { tier: number; players: Player[] }[];
}

/**
 * All of PlayerBoard's filter/sort state + derived data, extracted into a
 * hook so a caller can render the toolbar (search/tabs/column header) and
 * the rows in different places in its own layout -- specifically Live
 * Draft, which needs the toolbar to span the full page width above its
 * two-column grid (rows left, roster/recommendations sidebar right), not
 * confined to the rows' own column the way the combined `PlayerBoard`
 * below renders it.
 *
 * `ratings` is required, not internally sourced from `usePlayerRatings()` --
 * same reasoning as `PlayerBoard`'s own `ratings` prop below: every caller
 * already holds exactly one `usePlayerRatings()` instance (for the STAR
 * column's click-to-rate), and this hook needs to read that SAME instance
 * for the "STARRED" tab to filter correctly, not a second independent copy
 * that could drift a render behind.
 */
export function usePlayerBoard(
  players: Player[],
  ratings: Record<string, number>,
): PlayerBoardState {
  const [positionFilter, setPositionFilter] = useState<PositionFilterValue>("ALL");
  const [nameQuery, setNameQuery] = useState("");
  const [sortColumn, setSortColumn] = useState<SortColumn>("PPG");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  const onSort = (column: SortColumn) => {
    if (column === sortColumn) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDirection(DEFAULT_SORT_DIRECTION[column]);
    }
  };

  const filtered = useMemo(
    () => filterPlayers(players, positionFilter, nameQuery, ratings),
    [players, positionFilter, nameQuery, ratings],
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

  return {
    nameQuery,
    setNameQuery,
    positionFilter,
    setPositionFilter,
    sortColumn,
    sortDirection,
    onSort,
    tierGroups: sortedTierGroups,
  };
}

/** Search input + position tabs + sortable column header -- no sticky positioning of its own, so the caller decides how/where to pin it. */
export function PlayerBoardToolbar({
  nameQuery,
  setNameQuery,
  positionFilter,
  setPositionFilter,
  sortColumn,
  sortDirection,
  onSort,
  showColumnHeader,
}: Pick<
  PlayerBoardState,
  | "nameQuery"
  | "setNameQuery"
  | "positionFilter"
  | "setPositionFilter"
  | "sortColumn"
  | "sortDirection"
  | "onSort"
> & {
  /** False when there's nothing to show yet (e.g. filtered to zero players) -- no point sorting an empty list. */
  showColumnHeader: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center header-gap">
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
          onValueChange={(v) => setPositionFilter(v as PositionFilterValue)}
        >
          <TabsList>
            {POSITION_FILTERS.map((position) => (
              <TabsTrigger
                key={position}
                value={position}
                aria-label={position === "STARRED" ? "Starred" : undefined}
              >
                {position === "ALL" ? (
                  "All"
                ) : position === "STARRED" ? (
                  <Star className="size-3.5" />
                ) : (
                  position
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      {showColumnHeader && (
        <>
          <PlayerRowHeader sortColumn={sortColumn} sortDirection={sortDirection} onSort={onSort} />
          {/*
           * Mobile stand-in for the column header's sort buttons -- that
           * header (and its per-column click targets) is hidden below `md`
           * along with the rest of the fixed-width grid it belongs to (see
           * PlayerRow.tsx), so without this, sort would be stuck on
           * whichever column loaded first for anyone on a phone or tablet.
           */}
          <div className="flex items-center gap-2 md:hidden">
            <Select value={sortColumn} onValueChange={(v) => onSort(v as SortColumn)}>
              <SelectTrigger className="w-32" aria-label="Sort by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORTABLE_COLUMNS.map(({ key, label }) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => onSort(sortColumn)}
              aria-label={sortDirection === "asc" ? "Sort descending" : "Sort ascending"}
            >
              {sortDirection === "asc" ? <ChevronUp /> : <ChevronDown />}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/** Tier-grouped rows -- no sticky bar of its own; PlayerBoardToolbar (above) owns that. */
export function PlayerBoardRows({
  tierGroups,
  onSelect,
  recommendations,
  blockedPositions,
  notes,
  onNoteChange,
  ratings,
  onRatingChange,
  emptyMessage,
}: {
  tierGroups: PlayerBoardState["tierGroups"];
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in the stateless Cheat Sheet. */
  onSelect?: (player: Player) => void;
  /** Live Draft only -- highlights the best-value/best-at-need rows. Undefined on the stateless Cheat Sheet. */
  recommendations?: Recommendations;
  /** Live Draft/Mock Draft only -- positions with no roster room left for the relevant team (see RosterPanel's `blockedPositions`). Undefined on the stateless Cheat Sheet, where there's no roster to check against. */
  blockedPositions?: Set<Position>;
  /** Required in all three modes (unlike the Live/Mock-only props above) -- `usePlayerNotes()`'s output, same shared note store regardless of which view rendered this row. */
  notes: Record<string, string>;
  onNoteChange: (playerId: string, note: string) => void;
  /** Required in all three modes, same as `notes` -- `usePlayerRatings()`'s output. */
  ratings: Record<string, number>;
  onRatingChange: (playerId: string, rating: number) => void;
  emptyMessage: string;
}) {
  if (tierGroups.length === 0) {
    return <p className="text-body-sm leading-body-sm text-muted-foreground">{emptyMessage}</p>;
  }

  return (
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
              <PlayerRow
                key={player.id}
                player={player}
                onSelect={onSelect}
                highlightLabel={highlightLabelFor(player.id, recommendations)}
                disabled={blockedPositions?.has(player.position) ?? false}
                note={notes[player.id] ?? ""}
                onNoteChange={onNoteChange}
                rating={ratings[player.id] ?? 0}
                onRatingChange={onRatingChange}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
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
 *
 * Thin composition of `usePlayerBoard` + `PlayerBoardToolbar` +
 * `PlayerBoardRows` for callers that just want the standard single-column,
 * toolbar-stuck-above-its-own-rows layout (Cheat Sheet, LibraryView's
 * gallery). Live Draft calls the three pieces directly instead, since it
 * needs the toolbar to span a two-column grid it doesn't otherwise fit in.
 */
export function PlayerBoard({
  players,
  onSelect,
  recommendations,
  notes,
  onNoteChange,
  ratings,
  onRatingChange,
}: {
  players: Player[];
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in the stateless Cheat Sheet. */
  onSelect?: (player: Player) => void;
  /** Live Draft only -- highlights the best-value/best-at-need rows. Undefined on the stateless Cheat Sheet. */
  recommendations?: Recommendations;
  /**
   * Required, not internally sourced from `usePlayerNotes()` the way
   * `usePlayerBoard` is above -- unlike search/filter/sort state (which is
   * genuinely private to one board instance), notes are the same shared
   * store across every caller, and LibraryView's component gallery needs to
   * pass its own isolated, non-persisted demo state instead of touching
   * real localStorage with its synthetic "g1"/"g2" player ids.
   */
  notes: Record<string, string>;
  onNoteChange: (playerId: string, note: string) => void;
  /** Required, same reasoning as `notes` -- `usePlayerRatings()`'s output. Also what `usePlayerBoard` below reads for the "STARRED" tab, so this must be the exact same instance the caller uses for the STAR column, not a second one. */
  ratings: Record<string, number>;
  onRatingChange: (playerId: string, rating: number) => void;
}) {
  const board = usePlayerBoard(players, ratings);

  return (
    <div className="space-y-4">
      {/*
       * Filter tabs + column header stick together as one unit -- see
       * PlayerRowHeader's comment for why neither can be independently
       * `sticky` here. bg-background keeps scrolled tier sections from
       * showing through once this is pinned.
       */}
      <div className="sticky top-0 z-10 bg-background toolbar-padding">
        <PlayerBoardToolbar {...board} showColumnHeader={board.tierGroups.length > 0} />
      </div>

      <PlayerBoardRows
        tierGroups={board.tierGroups}
        onSelect={onSelect}
        recommendations={recommendations}
        notes={notes}
        onNoteChange={onNoteChange}
        ratings={ratings}
        onRatingChange={onRatingChange}
        emptyMessage={
          board.nameQuery.trim() !== ""
            ? `No players match "${board.nameQuery.trim()}".`
            : "No players to show."
        }
      />
    </div>
  );
}
