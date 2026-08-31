import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { rosterIdsForTeamSlot } from "@/lib/draftState";
import type { DraftPick, Player, Position, RosterSlots } from "@/lib/types";
import { FLEX_ELIGIBLE_POSITIONS } from "@/lib/types";

/** Named position slots that map 1:1 onto `Player.position` -- everything in `RosterSlots` except FLEX/BENCH. */
const NAMED_SLOT_KEYS: readonly Position[] = ["QB", "RB", "WR", "TE", "DST", "K"];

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
      // Bucketing is deliberately permissive even though `blockedPositions`
      // now hard-blocks new picks that would land here with nowhere free --
      // this still needs to render *something* sane for data drafted before
      // that gate existed (localStorage from an earlier version) rather than
      // silently dropping a real pick.
      buckets.BENCH.push(player);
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
 * Positions with genuinely nowhere left to go on this specific roster --
 * named slot full, FLEX either not eligible or full, AND bench full. Used
 * to hard-block drafting a player at a full position (LiveDraftBoard's
 * "mark next pick as" team, MockDraftSimulator's own roster) -- previously
 * nothing prevented drafting more players to a position/bench than the
 * roster actually had room for; `bucketRoster` itself was only ever a
 * greedy *display* bucketer, never an enforcement gate.
 */
export function blockedPositions(
  draftedIds: string[],
  players: Player[],
  rosterSlots: RosterSlots,
): Set<Position> {
  const buckets = bucketRoster(draftedIds, players, rosterSlots);
  const bucketByKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  const flex = bucketByKey.get("FLEX")!;
  const bench = bucketByKey.get("BENCH")!;
  const flexHasRoom = flex.filled < flex.capacity;
  const benchHasRoom = bench.filled < bench.capacity;

  const blocked = new Set<Position>();
  for (const position of NAMED_SLOT_KEYS) {
    const named = bucketByKey.get(position)!;
    const namedHasRoom = named.filled < named.capacity;
    const canUseFlex = FLEX_ELIGIBLE_POSITIONS.includes(position) && flexHasRoom;
    if (!namedHasRoom && !canUseFlex && !benchHasRoom) {
      blocked.add(position);
    }
  }
  return blocked;
}

/**
 * Whether this roster has no more picks to spare before it runs out of
 * rounds -- every pick it has left (`rounds` minus what it's drafted so
 * far) is already spoken for by a still-open named/FLEX slot. Shared by
 * `simulator.ts`'s bot "no luxury picks left, force the real need" rule
 * and `RecommendationPanel`'s DST/K eligibility gate (DST/K only ever get
 * recommended once there's no slack left to spend on them early -- see
 * LOW_PRIORITY_POSITIONS' doc comment there).
 *
 * Both call sites used to derive this from "is bench full" alone, back
 * when a draft always ran exactly `totalRosterSize(rosterSlots)` rounds --
 * bench-full and "no rounds left" were the same event by construction. Now
 * that `rounds` is independently configurable (`DraftConfig.rounds`), an
 * abbreviated draft can run out of rounds well before bench ever fills, so
 * this checks rounds directly instead of using bench capacity as a proxy.
 */
export function noSlackLeft(
  draftedIds: string[],
  players: Player[],
  rosterSlots: RosterSlots,
  rounds: number,
): boolean {
  const requiredSlotsOpen = bucketRoster(draftedIds, players, rosterSlots).reduce(
    (sum, bucket) =>
      bucket.key === "BENCH" ? sum : sum + Math.max(bucket.capacity - bucket.filled, 0),
    0,
  );
  const picksRemaining = rounds - draftedIds.length;
  return picksRemaining <= requiredSlotsOpen;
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
            <div className="flex items-baseline justify-between gap-2 text-body-sm leading-body-sm">
              <span className="flex min-w-0 items-baseline gap-1.5">
                <span className="shrink-0 font-body-sm">{bucket.label}</span>
                {/*
                 * BENCH only -- every other slot's label already names its
                 * one position (or, for FLEX, the fixed RB/WR/TE set), so a
                 * per-player position list there would just repeat the
                 * label. BENCH is the one slot that mixes positions, so it's
                 * the one place a user can't tell what's sitting there from
                 * the label alone.
                 */}
                {bucket.key === "BENCH" && bucket.players.length > 0 && (
                  <span className="truncate text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
                    ({bucket.players.map((p) => p.position).join(", ")})
                  </span>
                )}
              </span>
              <span className="shrink-0 text-muted-foreground">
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

export interface TeamColumnsTableRow {
  key: string | number;
  label: string;
  /** One cell's text for the given team slot -- computed lazily per column, not precomputed per row, so callers can pull from whatever per-team lookup they already built. */
  cell: (teamSlot: number) => string;
}

/**
 * Shared "one column per team" table shell -- a Card's contents are the
 * caller's own (title differs, e.g. "Round-by-round summary" vs. "Every
 * team's roster"), but the table itself (team-slot header row, truncated
 * cells) was previously duplicated between Mock Draft's round-by-round grid
 * and this file's own `AllTeamsRosterSummary` below. `rows` carries
 * whatever varies (a round number + player name, or a roster slot + list of
 * names) -- this component only knows how to lay a row out, not what a row
 * means.
 */
export function TeamColumnsTable({
  rowLabelHeader,
  teamSlots,
  yourTeamSlot,
  rows,
}: {
  rowLabelHeader: string;
  teamSlots: number[];
  yourTeamSlot: number;
  rows: TeamColumnsTableRow[];
}) {
  return (
    <table className="w-full min-w-max text-body-sm leading-body-sm">
      <thead>
        <tr>
          <th className="px-2 py-1 text-left text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
            {rowLabelHeader}
          </th>
          {teamSlots.map((slot) => (
            <th
              key={slot}
              className="px-2 py-1 text-left text-label-sm leading-label-sm tracking-label-sm text-muted-foreground"
            >
              {slot === yourTeamSlot ? `Team ${slot} (you)` : `Team ${slot}`}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t">
            <td className="px-2 py-1 text-muted-foreground">{row.label}</td>
            {teamSlots.map((slot) => (
              <td key={slot} className="max-w-40 truncate px-2 py-1">
                {row.cell(slot)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Every team's roster, bucketed by position slot -- the "summary of each
 * team's roster" shown when a draft (Live or Mock) completes. Unlike
 * `RosterPanel` (your own roster, named-slot lines + a bench position list),
 * this is all teams at once: rows are roster slots, columns are teams,
 * reusing the exact same `bucketRoster` greedy fill every other roster view
 * in this file already uses -- so "your roster" here and in `RosterPanel`
 * can never disagree about which bucket a given pick landed in.
 */
export function AllTeamsRosterSummary({
  picks,
  rosterSlots,
  teamCount,
  yourTeamSlot,
  players,
}: {
  picks: DraftPick[];
  rosterSlots: RosterSlots;
  teamCount: number;
  yourTeamSlot: number;
  players: Player[];
}) {
  // Keyed by primitive `teamCount`, not a freshly-allocated team-slot array
  // -- an array literal as a dependency would never be referentially equal
  // across renders, defeating this memo every time.
  const bucketsByTeam = useMemo(() => {
    const map = new Map<number, RosterSlotStatus[]>();
    for (let slot = 1; slot <= teamCount; slot++) {
      map.set(slot, bucketRoster(rosterIdsForTeamSlot(picks, slot), players, rosterSlots));
    }
    return map;
  }, [picks, teamCount, players, rosterSlots]);

  const teamSlots = Array.from({ length: teamCount }, (_, i) => i + 1);
  // Slot key/label/capacity order is identical for every team (bucketRoster
  // always returns SLOT_DISPLAY_ORDER) -- team 1's buckets are enough to
  // build the row list.
  const slotOrder = bucketsByTeam.get(teamSlots[0]) ?? [];
  const rows: TeamColumnsTableRow[] = slotOrder.map((slotStatus) => ({
    key: slotStatus.key,
    label:
      slotStatus.capacity > 0 ? `${slotStatus.label} (${slotStatus.capacity})` : slotStatus.label,
    cell: (teamSlot) => {
      const teamPlayers =
        bucketsByTeam.get(teamSlot)?.find((bucket) => bucket.key === slotStatus.key)?.players ?? [];
      return teamPlayers.length > 0 ? teamPlayers.map((p) => p.name).join(", ") : "--";
    },
  }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Every team&apos;s roster</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <TeamColumnsTable
          rowLabelHeader="Slot"
          teamSlots={teamSlots}
          yourTeamSlot={yourTeamSlot}
          rows={rows}
        />
      </CardContent>
    </Card>
  );
}

/**
 * A team's best possible STARTING lineup's total Sleeper season-point
 * projection -- "power" reads as "how many points is this team projected
 * to score this year," the most literal reading of a fantasy power
 * ranking. Deliberately PROJ, not the live recommendation engine's
 * historical-PPG-based `valueScore`: PROJ is forward-looking (accounts for
 * a new team situation a past-season average can't), and this is a
 * one-time post-draft summary, not a per-pick decision, so unlike blending
 * PROJ into `valueScore` there's no risk of it silently reshaping in-draft
 * recommendations -- PROJ stays display-only everywhere else (see
 * `StaticPlayerRecord.projectedPoints`'s doc comment).
 *
 * Bench doesn't count -- only players who'd actually fill a named/FLEX
 * slot (real fantasy power rankings work the same way: what a team can
 * start each week, not what it stashed). For each named position, the top
 * `rosterSlots[position]` players by `projectedPoints` fill that slot;
 * every remaining RB/WR/TE competes for the shared FLEX slot(s). This is
 * the provably optimal assignment for maximizing the total (a named slot
 * can only be filled by that exact position, so it should always take its
 * own best available; FLEX should always take whatever's left with the
 * highest value, regardless of position) -- deliberately NOT
 * `bucketRoster`'s draft-order greedy fill, which its own doc comment
 * already says is just a display bucketer, not an optimizer. A null
 * `projectedPoints` (no Sleeper projection entry) counts as 0 -- it still
 * occupies a slot if nothing better is available at that position (a real
 * team owner has to start someone), just contributes nothing to the total.
 */
export function projectedStartingLineupTotal(
  draftedIds: string[],
  players: Player[],
  rosterSlots: RosterSlots,
): number {
  const playerById = new Map(players.map((p) => [p.id, p]));
  const drafted = draftedIds
    .map((id) => playerById.get(id))
    .filter((p): p is Player => p !== undefined); // stale/unknown id -- skip gracefully, same as bucketRoster

  let total = 0;
  const usedIds = new Set<string>();

  for (const position of NAMED_SLOT_KEYS) {
    const atPosition = drafted
      .filter((p) => p.position === position)
      .sort((a, b) => (b.projectedPoints ?? 0) - (a.projectedPoints ?? 0));
    for (const starter of atPosition.slice(0, rosterSlots[position])) {
      total += starter.projectedPoints ?? 0;
      usedIds.add(starter.id);
    }
  }

  const flexPool = drafted
    .filter((p) => FLEX_ELIGIBLE_POSITIONS.includes(p.position) && !usedIds.has(p.id))
    .sort((a, b) => (b.projectedPoints ?? 0) - (a.projectedPoints ?? 0));
  for (const starter of flexPool.slice(0, rosterSlots.FLEX)) {
    total += starter.projectedPoints ?? 0;
  }

  return total;
}

export interface TeamPowerRanking {
  teamSlot: number;
  totalProjectedPoints: number;
}

/**
 * Every team, ranked by `projectedStartingLineupTotal` -- pulled out of
 * `PowerRanking` below so the ranking/tiebreak logic is directly unit-
 * testable (RosterPanel.test.ts) rather than only reachable through a DOM
 * render, matching this repo's "test logic as plain functions" convention
 * (see `filterPlayers`/`sortPlayers` in PlayerBoard.tsx). Ties (same total,
 * e.g. two teams that both whiffed identically) break by team slot number,
 * ascending -- deterministic, not draft-order or insertion-order dependent.
 */
export function rankTeamsByProjectedPoints(
  picks: DraftPick[],
  players: Player[],
  rosterSlots: RosterSlots,
  teamCount: number,
): TeamPowerRanking[] {
  const totals: TeamPowerRanking[] = Array.from({ length: teamCount }, (_, i) => {
    const teamSlot = i + 1;
    return {
      teamSlot,
      totalProjectedPoints: projectedStartingLineupTotal(
        rosterIdsForTeamSlot(picks, teamSlot),
        players,
        rosterSlots,
      ),
    };
  });
  return totals.sort(
    (a, b) => b.totalProjectedPoints - a.totalProjectedPoints || a.teamSlot - b.teamSlot,
  );
}

/**
 * "Who won the draft" at a glance -- every team ranked 1..N by
 * `projectedStartingLineupTotal`, shown alongside `AllTeamsRosterSummary`
 * once a draft (Live or Mock) completes. Same shared-by-both-modes
 * reasoning as everything else in this file: one implementation, not two
 * parallel forks.
 */
export function PowerRanking({
  picks,
  rosterSlots,
  teamCount,
  yourTeamSlot,
  players,
}: {
  picks: DraftPick[];
  rosterSlots: RosterSlots;
  teamCount: number;
  yourTeamSlot: number;
  players: Player[];
}) {
  const ranked = useMemo(
    () => rankTeamsByProjectedPoints(picks, players, rosterSlots, teamCount),
    [picks, players, rosterSlots, teamCount],
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Power ranking</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full min-w-max text-body-sm leading-body-sm">
          <thead>
            <tr>
              <th className="px-2 py-1 text-left text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
                Rank
              </th>
              <th className="px-2 py-1 text-left text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
                Team
              </th>
              <th className="px-2 py-1 text-left text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
                Projected points
              </th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((row, index) => (
              <tr key={row.teamSlot} className="border-t">
                <td className="px-2 py-1 text-muted-foreground">{index + 1}</td>
                <td className="px-2 py-1">
                  {row.teamSlot === yourTeamSlot
                    ? `Team ${row.teamSlot} (you)`
                    : `Team ${row.teamSlot}`}
                </td>
                <td className="px-2 py-1">{row.totalProjectedPoints.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
