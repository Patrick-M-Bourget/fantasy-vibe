import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Link } from "react-router-dom";
import { PlayerBoard } from "@/components/draft/PlayerBoard";
import { RosterPanel } from "@/components/draft/RosterPanel";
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
import { useDraftConfig } from "@/lib/draftConfig";
import { isMockDraftComplete, totalRosterSize, useMockDraftState } from "@/lib/mockDraftState";
import { pickNumberToRound, pickNumberToTeamSlot, rosterIdsForTeamSlot } from "@/lib/draftState";
import { simulateBotPick } from "@/lib/simulator";
import { getSleeperPlayerCache } from "@/lib/sleeper";
import { buildRankings } from "@/lib/rankings";
import type {
  DraftConfig,
  DraftPick,
  Player,
  ScoringType,
  SleeperPlayerStatus,
  StaticPlayerRecord,
} from "@/lib/types";

/**
 * Loaded via `import.meta.glob` rather than a static `import`, same pattern
 * as CheatSheet.tsx/LiveDraftBoard.tsx -- must not crash (or fail typecheck)
 * if `refresh-data.ts` hasn't been run yet.
 */
const playerModules = import.meta.glob("../../data/players.json", { eager: true }) as Record<
  string,
  { default: StaticPlayerRecord[] }
>;
const staticPlayers: StaticPlayerRecord[] = Object.values(playerModules)[0]?.default ?? [];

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

        <div className="grid gap-1.5">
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

/** One line of the pick log -- "1.03  (you)  -> CeeDee Lamb", per PRD.md's wireframe. */
function PickLogEntry({
  pick,
  teamCount,
  yourTeamSlot,
  playerName,
}: {
  pick: DraftPick;
  teamCount: number;
  yourTeamSlot: number;
  playerName: string;
}) {
  const round = pickNumberToRound(pick.pickNumber, teamCount);
  const positionInRound = pick.pickNumber - (round - 1) * teamCount;
  const isYou = pick.teamSlot === yourTeamSlot;

  return (
    <div className="flex items-baseline gap-3 text-body-sm leading-body-sm">
      <span className="w-12 shrink-0 text-muted-foreground">
        {round}.{String(positionInRound).padStart(2, "0")}
      </span>
      <span className="w-20 shrink-0 truncate">{isYou ? "(you)" : `Team ${pick.teamSlot}`}</span>
      <span className="min-w-0 truncate">&rarr; {playerName}</span>
    </div>
  );
}

function PickLog({
  picks,
  teamCount,
  yourTeamSlot,
  playerById,
}: {
  picks: DraftPick[];
  teamCount: number;
  yourTeamSlot: number;
  playerById: Map<string, Player>;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pick Log</CardTitle>
      </CardHeader>
      <CardContent className="max-h-96 space-y-1 overflow-y-auto">
        {picks.length === 0 ? (
          <p className="text-body-sm leading-body-sm text-muted-foreground">
            No picks yet -- the draft starts on the clock below.
          </p>
        ) : (
          picks.map((pick) => (
            <PickLogEntry
              key={pick.pickNumber}
              pick={pick}
              teamCount={teamCount}
              yourTeamSlot={yourTeamSlot}
              playerName={playerById.get(pick.playerId)?.name ?? pick.playerId}
            />
          ))
        )}
      </CardContent>
    </Card>
  );
}

/**
 * FR3.2 finished state: round-by-round summary for every team, built
 * directly from the ordered `picks` array (never a parallel data
 * structure) -- one row per round, one column per team slot.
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
  const rounds = totalRosterSize(config.rosterSlots);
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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-headline-md leading-headline-md font-headline-md">
          Mock draft complete
        </h2>
        <Button type="button" variant="outline" onClick={onReset}>
          New mock draft
        </Button>
      </div>

      <RosterPanel
        players={rankedPlayers}
        draftedIds={rosterIdsForTeamSlot(picks, yourTeamSlot)}
        rosterSlots={config.rosterSlots}
      />

      <Card>
        <CardHeader>
          <CardTitle>Round-by-round summary</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-max text-body-sm leading-body-sm">
            <thead>
              <tr>
                <th className="px-2 py-1 text-left text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
                  Rd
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
              {Array.from({ length: rounds }, (_, i) => i + 1).map((round) => (
                <tr key={round} className="border-t">
                  <td className="px-2 py-1 text-muted-foreground">{round}</td>
                  {teamSlots.map((slot) => (
                    <td key={slot} className="max-w-40 truncate px-2 py-1">
                      {byRoundAndTeam.get(round)?.get(slot) ?? "--"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Phase 3 composition (FR3.1-FR3.3): setup / in-progress / finished, per
 * PRD.md's pick-log wireframe. Reuses Phase 1/2's ranking + roster-need
 * logic unchanged -- `RosterPanel`, `RecommendationPanel`, and `PlayerBoard`
 * are the exact same implementations Live Draft uses, not parallel copies.
 * Uses the combined `PlayerBoard` directly (not the split
 * `usePlayerBoard`/`PlayerBoardToolbar`/`PlayerBoardRows` pieces Live Draft
 * needs) since this layout has no sidebar for the toolbar to need to span
 * -- PRD.md's wireframe here is a single stacked column, not two.
 */
export function MockDraftSimulator() {
  const [config] = useDraftConfig();
  const [statuses, setStatuses] = useState<SleeperPlayerStatus[]>([]);
  const { state, startRun, markDrafted, reset } = useMockDraftState();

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

  const complete = state
    ? isMockDraftComplete(state.picks, config.teamCount, config.rosterSlots)
    : false;
  const onTheClock = state ? pickNumberToTeamSlot(state.currentPick, config.teamCount) : null;
  const isYourTurn = state !== null && onTheClock === state.pickSlot;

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

  const recommendations = useMemo(
    () => getRecommendations(rankedPlayers, draftedIds, yourRoster, config),
    [rankedPlayers, draftedIds, yourRoster, config],
  );

  const handleSelect = (player: Player) => {
    if (!state) return;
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

  const currentRound = pickNumberToRound(state.currentPick, config.teamCount);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="rounded-lg border bg-card px-3 py-1.5 text-body-sm leading-body-sm text-muted-foreground">
          Round {currentRound}, Pick {state.currentPick} -- on the clock: Team {onTheClock}
          {isYourTurn ? " (you)" : ""}
        </p>

        {/* Same discreet-icon + confirm pattern as Live Draft's reset -- restarting a mock draft is common (that's the point of a simulator), but still discards the whole run, so it still gets a confirm step. */}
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
      />

      {isYourTurn && (
        <PlayerBoard
          players={availablePlayers}
          onSelect={handleSelect}
          recommendations={recommendations}
        />
      )}

      <RosterPanel
        players={rankedPlayers}
        draftedIds={yourRoster}
        rosterSlots={config.rosterSlots}
      />

      {isYourTurn && (
        <RecommendationPanel recommendations={recommendations} onSelect={handleSelect} />
      )}
    </div>
  );
}
