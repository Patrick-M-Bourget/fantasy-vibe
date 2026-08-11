import { useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { PlayerBoard } from "@/components/draft/PlayerBoard";
import { RosterPanel } from "@/components/draft/RosterPanel";
import { RecommendationPanel } from "@/components/draft/RecommendationPanel";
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
import { pickNumberToTeamSlot, useLiveDraftState } from "@/lib/draftState";
import { getSleeperPlayerCache } from "@/lib/sleeper";
import { buildRankings } from "@/lib/rankings";
import type { Player, SleeperPlayerStatus, StaticPlayerRecord } from "@/lib/types";

/**
 * Loaded via `import.meta.glob` rather than a static `import`, same pattern
 * as CheatSheet.tsx -- must not crash (or fail typecheck) if
 * `refresh-data.ts` hasn't been run yet. Zero matches resolves to an empty
 * array either way.
 */
const playerModules = import.meta.glob("../../data/players.json", { eager: true }) as Record<
  string,
  { default: StaticPlayerRecord[] }
>;
const staticPlayers: StaticPlayerRecord[] = Object.values(playerModules)[0]?.default ?? [];

/**
 * Phase 2 composition (FR2.1-FR2.5): loads config + static/live player data
 * + rankings the same way CheatSheet does, then layers `draftState.ts`'s
 * pick-tracking on top. Two-column layout per PRD.md's wireframe --
 * `PlayerBoard` (available players) on the left, `RosterPanel` +
 * `RecommendationPanel` stacked in a right sidebar.
 */
export function LiveDraftBoard() {
  const [config] = useDraftConfig();
  const [statuses, setStatuses] = useState<SleeperPlayerStatus[]>([]);
  const { state, markDrafted, undo, reset, yourTeamSlot, yourRoster } = useLiveDraftState(config);
  const onTheClock = pickNumberToTeamSlot(state.currentPick, config.teamCount);

  // Which team slot the next marked-drafted player is attributed to -- FR2.1
  // is "mark any player as drafted by anyone," so this is a plain select,
  // not enforced turn order. Defaults to whoever's actually on the clock and
  // re-syncs to that after every pick (currentPick changing is the signal),
  // so entering picks from a real draft as they happen doesn't require
  // reselecting the dropdown every time -- still overridable per-pick, e.g.
  // to log an out-of-order or traded pick. Adjusted during render, React's
  // documented alternative to a setState-in-effect for this exact case.
  const [pickingTeamSlot, setPickingTeamSlot] = useState(onTheClock);
  const [syncedPick, setSyncedPick] = useState(state.currentPick);
  if (state.currentPick !== syncedPick) {
    setSyncedPick(state.currentPick);
    setPickingTeamSlot(onTheClock);
  }

  useEffect(() => {
    let cancelled = false;
    getSleeperPlayerCache()
      .then((cache) => {
        if (!cancelled) setStatuses(cache.players);
      })
      .catch(() => {
        // Same graceful-degrade as CheatSheet -- Sleeper enrichment is an
        // overlay, not load-bearing for the board to render.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const rankedPlayers = useMemo(
    () => buildRankings(staticPlayers, config, statuses),
    [config, statuses],
  );

  const draftedIds = useMemo(() => new Set(state.picks.map((p) => p.playerId)), [state.picks]);
  const availablePlayers = useMemo(
    () => rankedPlayers.filter((p) => !draftedIds.has(p.id)),
    [rankedPlayers, draftedIds],
  );

  const teamSlotOptions = Array.from({ length: config.teamCount }, (_, i) => i + 1);

  const handleSelect = (player: Player) => {
    markDrafted(player.id, pickingTeamSlot);
  };

  if (staticPlayers.length === 0) {
    return (
      <p className="text-body-sm leading-body-sm text-muted-foreground">
        No ranking data yet -- run <code>npm run refresh-data</code> and reload.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="mark-as-team">Mark next pick as</Label>
            <Select
              value={String(pickingTeamSlot)}
              onValueChange={(v) => setPickingTeamSlot(Number.parseInt(v, 10))}
            >
              <SelectTrigger id="mark-as-team" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {teamSlotOptions.map((slot) => (
                  <SelectItem key={slot} value={String(slot)}>
                    {slot === yourTeamSlot ? `Team ${slot} (you)` : `Team ${slot}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <p className="rounded-lg border bg-card px-3 py-1.5 text-body-sm leading-body-sm text-muted-foreground">
            Pick {state.currentPick} -- on the clock: Team {onTheClock}
            {onTheClock === yourTeamSlot ? " (you)" : ""}
          </p>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              onClick={undo}
              disabled={state.picks.length === 0}
            >
              Undo last pick
            </Button>

            {/*
             * Discreet icon, not a labeled button -- restarting a draft is
             * rare and destructive (wipes every pick), so it shouldn't read
             * as equally weighted with "Undo last pick" in the same row.
             * AlertDialog gates the actual reset behind a confirm step.
             */}
            <AlertDialog>
              <Tooltip>
                <TooltipTrigger asChild>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={state.picks.length === 0}
                      aria-label="Reset draft"
                    >
                      <RotateCcw />
                    </Button>
                  </AlertDialogTrigger>
                </TooltipTrigger>
                <TooltipContent>Reset draft</TooltipContent>
              </Tooltip>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Reset this draft?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This clears every pick and restarts at pick 1. It can't be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={reset}>
                    Reset draft
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>

        <PlayerBoard players={availablePlayers} onSelect={handleSelect} />
      </div>

      <div className="space-y-6">
        <RosterPanel
          players={rankedPlayers}
          draftedIds={yourRoster}
          rosterSlots={config.rosterSlots}
        />
        <RecommendationPanel
          players={rankedPlayers}
          draftedIds={[...draftedIds]}
          yourRosterIds={yourRoster}
          config={config}
        />
      </div>
    </div>
  );
}
