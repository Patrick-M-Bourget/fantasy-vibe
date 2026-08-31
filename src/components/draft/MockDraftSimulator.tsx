import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Link } from "react-router-dom";
import {
  PlayerBoardRows,
  PlayerBoardToolbar,
  usePlayerBoard,
} from "@/components/draft/PlayerBoard";
import { PickLog } from "@/components/draft/PickLog";
import {
  AllTeamsRosterSummary,
  blockedPositions,
  PowerRanking,
  RosterPanel,
  TeamColumnsTable,
} from "@/components/draft/RosterPanel";
import { getRecommendations, RecommendationPanel } from "@/components/draft/RecommendationPanel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { pickNumberToRound, pickNumberToTeamSlot, rosterIdsForTeamSlot } from "@/lib/draftState";
import { usePlayerNotes } from "@/lib/playerNotes";
import { usePlayerRatings } from "@/lib/playerRatings";
import { simulateBotPick } from "@/lib/simulator";
import { getSleeperPlayerCache } from "@/lib/sleeper";
import { buildRankings } from "@/lib/rankings";
import { staticPlayers } from "@/lib/staticPlayers";
import type {
  DraftConfig,
  DraftPick,
  DraftState,
  Player,
  ScoringType,
  SleeperPlayerStatus,
} from "@/lib/types";

const SCORING_LABEL: Record<ScoringType, string> = {
  standard: "Standard",
  "half-ppr": "Half-PPR",
  ppr: "PPR",
};

/**
 * FR3.2 setup state: reuses the shared `DraftConfig`'s team count/scoring/
 * roster construction as read-only display (changing those happens on the
 * real Config page) -- pick slot is the one field this screen actually
 * lets you override, per run, without writing back to `DraftConfig`
 * (PRD.md: "practicing from slot 1 one run and slot 12 the next is the
 * actual point of a mock simulator").
 */
function MockDraftSetup({
  config,
  onStart,
}: {
  config: DraftConfig;
  onStart: (pickSlot: number) => void;
}) {
  const [pickSlot, setPickSlot] = useState(config.pickSlot);
  const pickSlotOptions = Array.from({ length: config.teamCount }, (_, i) => i + 1);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Set up a mock draft</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-body-sm leading-body-sm text-muted-foreground">
          {config.teamCount} teams &middot; {SCORING_LABEL[config.scoringType]} scoring &middot;{" "}
          <Link to="/config" className="text-primary underline-offset-2 hover:underline">
            change league settings in Config
          </Link>
          .
        </p>

        <div className="grid inline-gap">
          <Label htmlFor="mock-pick-slot">Your pick slot for this run</Label>
          <Select
            value={String(pickSlot)}
            onValueChange={(v) => setPickSlot(Number.parseInt(v, 10))}
          >
            <SelectTrigger id="mock-pick-slot" className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pickSlotOptions.map((slot) => (
                <SelectItem key={slot} value={String(slot)}>
                  Pick {slot}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Button type="button" onClick={() => onStart(pickSlot)}>
          Start mock draft
        </Button>
      </CardContent>
    </Card>
  );
}

/**
 * FR3.2 finished state: your own roster, every team's roster bucketed by
 * position slot, and a round-by-round pick log -- all built directly from
 * the ordered `picks` array (never a parallel data structure).
 */
function MockDraftSummary({
  picks,
  config,
  yourTeamSlot,
  rankedPlayers,
  playerById,
  onReset,
}: {
  picks: DraftPick[];
  config: DraftConfig;
  yourTeamSlot: number;
  rankedPlayers: Player[];
  playerById: Map<string, Player>;
  onReset: () => void;
}) {
  // config.rounds, not rosterSlots' totals -- the draft's actual round
  // count and a roster's full construction target can now differ (see
  // DraftConfig.rounds's doc comment), so this table's row count has to
  // track the former.
  const teamSlots = Array.from({ length: config.teamCount }, (_, i) => i + 1);

  const byRoundAndTeam = useMemo(() => {
    const map = new Map<number, Map<number, string>>();
    for (const pick of picks) {
      const round = pickNumberToRound(pick.pickNumber, config.teamCount);
      if (!map.has(round)) map.set(round, new Map());
      const playerName = playerById.get(pick.playerId)?.name ?? pick.playerId;
      map.get(round)!.set(pick.teamSlot, playerName);
    }
    return map;
  }, [picks, config.teamCount, playerById]);

  const roundRows = Array.from({ length: config.rounds }, (_, i) => {
    const round = i + 1;
    return {
      key: round,
      label: String(round),
      cell: (teamSlot: number) => byRoundAndTeam.get(round)?.get(teamSlot) ?? "--",
    };
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between header-gap">
        <h2 className="text-headline-md leading-headline-md font-headline-md">
          Mock draft complete
        </h2>
        <Button type="button" variant="outline" onClick={onReset}>
          New mock draft
        </Button>
      </div>

      <PowerRanking
        picks={picks}
        rosterSlots={config.rosterSlots}
        teamCount={config.teamCount}
        yourTeamSlot={yourTeamSlot}
        players={rankedPlayers}
      />

      <RosterPanel
        players={rankedPlayers}
        draftedIds={rosterIdsForTeamSlot(picks, yourTeamSlot)}
        rosterSlots={config.rosterSlots}
      />

      <AllTeamsRosterSummary
        picks={picks}
        rosterSlots={config.rosterSlots}
        teamCount={config.teamCount}
        yourTeamSlot={yourTeamSlot}
        players={rankedPlayers}
      />

      <Card>
        <CardHeader>
          <CardTitle>Round-by-round summary</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <TeamColumnsTable
            rowLabelHeader="Rd"
            teamSlots={teamSlots}
            yourTeamSlot={yourTeamSlot}
            rows={roundRows}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export interface MockDraftSimulatorProps {
  config: DraftConfig;
  state: DraftState | null;
  startRun: (pickSlot: number) => void;
  markDrafted: (playerId: string, teamSlot: number) => void;
  reset: () => void;
  complete: boolean;
  isYourTurn: boolean;
}

/**
 * Phase 3 composition (FR3.1-FR3.3): setup / in-progress / finished, per
 * PRD.md's pick-log wireframe. Reuses Phase 1/2's ranking + roster-need
 * logic unchanged -- `RosterPanel`, `RecommendationPanel`, and
 * `usePlayerBoard`/`PlayerBoardToolbar`/`PlayerBoardRows` are the exact same
 * implementations Live Draft uses, not parallel copies.
 *
 * `config`/`state`/etc. are props, not this component's own hook calls --
 * MockDraftPage owns `useDraftConfig`/`useMockDraftState` so the "Round X,
 * Pick Y" status can live next to the page title (matching Live Draft's
 * architecture, not just its CSS), with exactly one mock-draft-state
 * instance.
 *
 * On your turn, uses the split `usePlayerBoard`/`PlayerBoardToolbar`/
 * `PlayerBoardRows` pieces (not the combined `PlayerBoard`) so the toolbar
 * can span a two-column grid -- rows left, roster/recommendations pinned
 * right -- the same layout Live Draft already has, rather than forcing you
 * to scroll past the whole board to see your own roster. Off your turn,
 * there's no board to scroll past, so RosterPanel alone stays single-column.
 */
export function MockDraftSimulator({
  config,
  state,
  startRun,
  markDrafted,
  reset,
  complete,
  isYourTurn,
}: MockDraftSimulatorProps) {
  const [statuses, setStatuses] = useState<SleeperPlayerStatus[]>([]);
  const { notes, setNote } = usePlayerNotes();
  const { ratings, setRating } = usePlayerRatings();

  useEffect(() => {
    let cancelled = false;
    getSleeperPlayerCache()
      .then((cache) => {
        if (!cancelled) setStatuses(cache.players);
      })
      .catch(() => {
        // Same graceful-degrade as CheatSheet/LiveDraftBoard -- Sleeper
        // enrichment is an overlay, not load-bearing for the board to render.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rankedPlayers = useMemo(
    () => buildRankings(staticPlayers, config, statuses),
    [config, statuses],
  );
  const playerById = useMemo(() => new Map(rankedPlayers.map((p) => [p.id, p])), [rankedPlayers]);

  // FR3.1's "opponent picks resolve instantly": every render where it's a
  // bot's turn (and the draft isn't over), simulate exactly one pick. That
  // pick changes `state`, which re-triggers this same effect for the next
  // bot's turn, chaining through consecutive bot picks automatically until
  // it's your turn or the draft ends -- no artificial delay, no manual loop.
  useEffect(() => {
    if (!state || complete || isYourTurn || rankedPlayers.length === 0) return;
    const botTeamSlot = pickNumberToTeamSlot(state.currentPick, config.teamCount);
    const botRosterIds = rosterIdsForTeamSlot(state.picks, botTeamSlot);
    const draftedIds = state.picks.map((p) => p.playerId);
    const pick = simulateBotPick(rankedPlayers, draftedIds, botRosterIds, config);
    if (pick) {
      markDrafted(pick.id, botTeamSlot);
    }
  }, [state, complete, isYourTurn, rankedPlayers, config, markDrafted]);

  const draftedIds = useMemo(() => new Set(state?.picks.map((p) => p.playerId) ?? []), [state]);
  const availablePlayers = useMemo(
    () => rankedPlayers.filter((p) => !draftedIds.has(p.id)),
    [rankedPlayers, draftedIds],
  );
  const yourRoster = useMemo(
    () => (state ? rosterIdsForTeamSlot(state.picks, state.pickSlot) : []),
    [state],
  );

  const board = usePlayerBoard(availablePlayers, ratings);

  const recommendations = useMemo(
    () =>
      getRecommendations(
        rankedPlayers,
        draftedIds,
        yourRoster,
        config,
        state
          ? { picks: state.picks, currentPick: state.currentPick, yourTeamSlot: state.pickSlot }
          : undefined,
        config.recommendationSettings,
      ),
    [rankedPlayers, draftedIds, yourRoster, config, state],
  );

  // Positions with nowhere left to go on your own roster -- previously
  // nothing stopped drafting more players to a position/bench than the
  // roster actually had room for.
  const blocked = useMemo(
    () => blockedPositions(yourRoster, rankedPlayers, config.rosterSlots),
    [yourRoster, rankedPlayers, config.rosterSlots],
  );

  const handleSelect = (player: Player) => {
    if (!state) return;
    if (blocked.has(player.position)) return; // hard block -- PlayerRow/RecommendationPanel already show this as disabled
    markDrafted(player.id, state.pickSlot);
  };

  if (staticPlayers.length === 0) {
    return (
      <p className="text-body-sm leading-body-sm text-muted-foreground">
        No ranking data yet -- run <code>npm run refresh-data</code> and reload.
      </p>
    );
  }

  if (!state) {
    return <MockDraftSetup config={config} onStart={startRun} />;
  }

  if (complete) {
    return (
      <MockDraftSummary
        picks={state.picks}
        config={config}
        yourTeamSlot={state.pickSlot}
        rankedPlayers={rankedPlayers}
        playerById={playerById}
        onReset={reset}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Same discreet-icon + confirm pattern as Live Draft's reset -- restarting a mock draft is common (that's the point of a simulator), but still discards the whole run, so it still gets a confirm step. */}
      <div className="flex items-center justify-end">
        <AlertDialog>
          <Tooltip>
            <TooltipTrigger asChild>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="outline" size="icon" aria-label="New mock draft">
                  <RotateCcw />
                </Button>
              </AlertDialogTrigger>
            </TooltipTrigger>
            <TooltipContent>New mock draft</TooltipContent>
          </Tooltip>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Start a new mock draft?</AlertDialogTitle>
              <AlertDialogDescription>
                This discards the current run and returns to setup. It can't be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={reset}>
                New mock draft
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      <PickLog
        picks={state.picks}
        teamCount={config.teamCount}
        yourTeamSlot={state.pickSlot}
        playerById={playerById}
        emptyMessage="No picks yet -- the draft starts on the clock below."
      />

      {isYourTurn ? (
        <div className="space-y-4">
          <div className="sticky top-0 z-10 bg-background toolbar-padding">
            <PlayerBoardToolbar {...board} showColumnHeader={board.tierGroups.length > 0} />
          </div>

          <div className="grid grid-cols-1 layout-gap lg:grid-cols-[minmax(0,1fr)_320px]">
            <PlayerBoardRows
              tierGroups={board.tierGroups}
              onSelect={handleSelect}
              recommendations={recommendations}
              blockedPositions={blocked}
              notes={notes}
              onNoteChange={setNote}
              ratings={ratings}
              onRatingChange={setRating}
              emptyMessage={
                board.nameQuery.trim() !== ""
                  ? `No players match "${board.nameQuery.trim()}".`
                  : "No players to show."
              }
            />

            {/* Same sticky sidebar treatment as Live Draft -- see LiveDraftBoard.tsx's comment for why `self-start` and `top-24` are both required, not optional. */}
            <div className="sticky top-24 h-fit space-y-6 self-start">
              <RosterPanel
                players={rankedPlayers}
                draftedIds={yourRoster}
                rosterSlots={config.rosterSlots}
              />
              <RecommendationPanel
                recommendations={recommendations}
                onSelect={handleSelect}
                blockedPositions={blocked}
              />
            </div>
          </div>
        </div>
      ) : (
        <RosterPanel
          players={rankedPlayers}
          draftedIds={yourRoster}
          rosterSlots={config.rosterSlots}
        />
      )}
    </div>
  );
}
