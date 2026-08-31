import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { rosterIdsForTeamSlot } from "@/lib/draftState";
import type { LiveDraftSessionsActions } from "@/lib/draftState";
import { usePlayerNotes } from "@/lib/playerNotes";
import { usePlayerRatings } from "@/lib/playerRatings";
import { getSleeperPlayerCache } from "@/lib/sleeper";
import { buildRankings } from "@/lib/rankings";
import { staticPlayers } from "@/lib/staticPlayers";
import type { DraftConfig, Player, SleeperPlayerStatus } from "@/lib/types";

/**
 * Phase 2 composition (FR2.1-FR2.5): loads static/live player data + rankings
 * the same way CheatSheet does, then layers `draftState.ts`'s pick-tracking
 * on top. Two-column layout per PRD.md's wireframe -- `PlayerBoard`
 * (available players) on the left, `RosterPanel` + `RecommendationPanel`
 * stacked in a right sidebar.
 *
 * `config`/`activeSession`/etc. are props, not this component's own hook
 * calls -- LiveDraftPage owns `useDraftConfig`/`useLiveDraftSessions` so the
 * "Round X, Pick Y" status can live next to the page title instead of
 * buried in this board's toolbar, with exactly one
 * `useLiveDraftSessions` instance (not two independent copies that could
 * drift out of sync with each other).
 */
export function LiveDraftBoard({
  config,
  sessions,
  activeSession,
  switchToSession,
  startNewSession,
  deleteSession,
  markDrafted,
  undo,
  yourTeamSlot,
  yourRoster,
  complete,
  onTheClock,
}: Pick<
  LiveDraftSessionsActions,
  | "sessions"
  | "activeSession"
  | "switchToSession"
  | "startNewSession"
  | "deleteSession"
  | "markDrafted"
  | "undo"
  | "yourTeamSlot"
  | "yourRoster"
  | "complete"
> & {
  config: DraftConfig;
  onTheClock: number;
}) {
  const [statuses, setStatuses] = useState<SleeperPlayerStatus[]>([]);
  const { notes, setNote } = usePlayerNotes();
  const { ratings, setRating } = usePlayerRatings();

  // The config actually in effect for THIS draft -- teamCount/rounds/
  // pickSlot come from the active session's own frozen values (see
  // LiveDraftSession's doc comment), not necessarily today's live Config,
  // which may since have been edited for a *different* saved draft.
  // scoringType/rosterSlots/recommendationSettings stay live/global: those
  // only affect how players are ranked/displayed today, not this specific
  // draft's pick attribution, so there's no correctness reason to freeze
  // them and every reason to want today's freshest values.
  const effectiveConfig: DraftConfig = useMemo(
    () => ({
      ...config,
      teamCount: activeSession.teamCount,
      rounds: activeSession.rounds,
      pickSlot: activeSession.state.pickSlot,
    }),
    [config, activeSession.teamCount, activeSession.rounds, activeSession.state.pickSlot],
  );
  const state = activeSession.state;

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
    () => buildRankings(staticPlayers, effectiveConfig, statuses),
    [effectiveConfig, statuses],
  );
  const playerById = useMemo(() => new Map(rankedPlayers.map((p) => [p.id, p])), [rankedPlayers]);

  const draftedIds = useMemo(() => new Set(state.picks.map((p) => p.playerId)), [state.picks]);
  const availablePlayers = useMemo(
    () => rankedPlayers.filter((p) => !draftedIds.has(p.id)),
    [rankedPlayers, draftedIds],
  );

  const board = usePlayerBoard(availablePlayers, ratings);

  const teamSlotOptions = Array.from({ length: effectiveConfig.teamCount }, (_, i) => i + 1);

  // Positions with nowhere left to go on whichever team the next pick is
  // being attributed to (`pickingTeamSlot`, not always "you") -- previously
  // nothing stopped drafting more players to a position/bench than that
  // team's roster actually had room for.
  const blocked = useMemo(
    () =>
      blockedPositions(
        rosterIdsForTeamSlot(state.picks, pickingTeamSlot),
        rankedPlayers,
        effectiveConfig.rosterSlots,
      ),
    [state.picks, pickingTeamSlot, rankedPlayers, effectiveConfig.rosterSlots],
  );

  const handleSelect = (player: Player) => {
    if (blocked.has(player.position)) return; // hard block -- PlayerRow/RecommendationPanel already show this as disabled
    markDrafted(player.id, pickingTeamSlot);
  };

  // Computed once here (not inside RecommendationPanel) so the exact same
  // object drives both the "Recommended" panel's two lines and PlayerBoard's
  // row-highlighting -- one call to the FR2.4 valuation function, not two
  // independently-run calls that could theoretically drift.
  //
  // turnContext is always about YOUR OWN next turn/history, never
  // `pickingTeamSlot` (the "mark next pick as" dropdown, which can log a
  // different team's pick) -- "will this survive to my next pick" only
  // means something relative to when *you* pick again.
  const recommendations = useMemo(
    () =>
      getRecommendations(
        rankedPlayers,
        draftedIds,
        yourRoster,
        effectiveConfig,
        { picks: state.picks, currentPick: state.currentPick, yourTeamSlot },
        effectiveConfig.recommendationSettings,
      ),
    [
      rankedPlayers,
      draftedIds,
      yourRoster,
      effectiveConfig,
      state.picks,
      state.currentPick,
      yourTeamSlot,
    ],
  );

  if (staticPlayers.length === 0) {
    return (
      <p className="text-body-sm leading-body-sm text-muted-foreground">
        No ranking data yet -- run <code>npm run refresh-data</code> and reload.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {/*
       * Full width, above the two-column grid -- previously lived inside the
       * left column, which put the right sidebar's top (aligned to the grid
       * row) level with this toolbar instead of with PlayerBoard. Moving it
       * out makes PlayerBoard and the sidebar the grid's only two children,
       * so their tops line up with each other automatically.
       */}
      <div className="flex flex-wrap items-end justify-between header-gap">
        <div className="grid inline-gap">
          <Label htmlFor="draft-session">Draft</Label>
          <Select value={activeSession.id} onValueChange={switchToSession}>
            <SelectTrigger id="draft-session" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sessions.map((session) => (
                <SelectItem key={session.id} value={session.id}>
                  {session.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center inline-gap">
          {/*
           * Not gated behind a confirm step -- unlike the old single-draft
           * "Reset" it replaces, this never destroys anything. Every
           * previous draft (this one included) stays right where it is,
           * switchable back to any time.
           */}
          <Button type="button" variant="outline" onClick={startNewSession}>
            New draft
          </Button>

          {/*
           * Discreet icon, not a labeled button -- deleting a saved draft is
           * rare and destructive (wipes every pick logged in it), so it
           * shouldn't read as equally weighted with "New draft" in the same
           * row. AlertDialog gates the actual deletion behind a confirm
           * step, same pattern the old in-place "Reset" used.
           */}
          <AlertDialog>
            <Tooltip>
              <TooltipTrigger asChild>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Delete this draft"
                  >
                    <Trash2 />
                  </Button>
                </AlertDialogTrigger>
              </TooltipTrigger>
              <TooltipContent>Delete this draft</TooltipContent>
            </Tooltip>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete &quot;{activeSession.name}&quot;?</AlertDialogTitle>
                <AlertDialogDescription>
                  Permanently removes this draft and every pick logged in it. It can&apos;t be
                  undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => deleteSession(activeSession.id)}
                >
                  Delete draft
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      <div className="flex flex-wrap items-end justify-between header-gap">
        <div className="grid inline-gap">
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

        <Button type="button" variant="outline" onClick={undo} disabled={state.picks.length === 0}>
          Undo last pick
        </Button>
      </div>

      {complete ? (
        /*
         * FR2's end condition (this session's own frozen rounds -- see
         * effectiveConfig above): board is replaced by a finished view once
         * `teamCount * rounds` picks exist, matching Mock Draft's finished
         * state -- your roster, every team's roster bucketed by position,
         * and the full pick log. This is a derived flag, not a one-way
         * latch (see `complete`'s doc comment on `LiveDraftSessionsActions`):
         * Undo (still in the toolbar above) or raising `rounds` back up in
         * Config un-hides the board again -- a real draft running longer
         * than planned isn't a dead end, and neither is switching to a
         * DIFFERENT, still-in-progress draft via the switcher above.
         */
        <div className="space-y-4">
          <h2 className="text-headline-md leading-headline-md font-headline-md">Draft complete</h2>
          <PowerRanking
            picks={state.picks}
            rosterSlots={effectiveConfig.rosterSlots}
            teamCount={effectiveConfig.teamCount}
            yourTeamSlot={yourTeamSlot}
            players={rankedPlayers}
          />
          <RosterPanel
            players={rankedPlayers}
            draftedIds={yourRoster}
            rosterSlots={effectiveConfig.rosterSlots}
          />
          <AllTeamsRosterSummary
            picks={state.picks}
            rosterSlots={effectiveConfig.rosterSlots}
            teamCount={effectiveConfig.teamCount}
            yourTeamSlot={yourTeamSlot}
            players={rankedPlayers}
          />
          <PickLog
            picks={state.picks}
            teamCount={effectiveConfig.teamCount}
            yourTeamSlot={yourTeamSlot}
            playerById={playerById}
            emptyMessage="No picks logged yet."
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 layout-gap lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4">
            {/*
             * Confined to this grid column (not full width) -- PlayerRow's
             * fixed-width column template makes the header's PPG/ADP/TEAM/BYE/
             * STATUS columns land wherever THIS container's right edge is.
             * Rendering it full width (spanning the sidebar's space too, as a
             * previous version did) stretched the header's own PLAYER column
             * wider than the rows', shifting every column after it out of
             * alignment with the actual data below. Keeping the toolbar and
             * PlayerBoardRows as one wrapped child here (rather than the
             * toolbar sitting outside the grid) still leaves the grid with
             * exactly two children -- this div and the sidebar -- so their
             * tops still line up automatically, same as the "Mark next pick
             * as" bar above achieves by staying outside the grid entirely.
             */}
            <div className="sticky top-0 z-10 bg-background toolbar-padding">
              <PlayerBoardToolbar {...board} showColumnHeader={board.tierGroups.length > 0} />
            </div>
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
          </div>

          {/*
           * Sticky, not just static -- the left column is much taller than the
           * viewport on a long board, so without this the roster/
           * recommendations would scroll away entirely while scanning
           * available players. `self-start` is required, not optional: the
           * default `align-items: stretch` would grow this element to the
           * full grid ROW height (matching the rows column's, since it's the
           * taller sibling), and a sticky element that's already as tall as
           * its own scroll range has nothing left to "stick" against -- it
           * just scrolls normally with the rest of the row. `self-start` keeps
           * this element at its own natural (short) height instead, anchored
           * to the top of the row, which is what actually gives `sticky`
           * something to stick to.
           *
           * `top-24` (96px), not `top-0`: the toolbar above (in the other grid
           * column) is ALSO sticky at the true top of the page, so this
           * sidebar needs to stick just below it, not underneath/behind it.
           * 96px comes from that toolbar's own rendered height (toolbar-padding
           * wrapper padding + the search/tabs row + the column header row) --
           * approximate, not measured live, so it may need a small nudge if
           * the toolbar's height ever changes.
           */}
          <div className="sticky top-24 h-fit space-y-6 self-start">
            <RosterPanel
              players={rankedPlayers}
              draftedIds={yourRoster}
              rosterSlots={effectiveConfig.rosterSlots}
            />
            <RecommendationPanel
              recommendations={recommendations}
              onSelect={handleSelect}
              blockedPositions={blocked}
            />
            {/*
             * Undo removes the most recent pick with no on-screen confirmation
             * of what that pick even was -- this is the only place in Live
             * Draft to see pick history at all, matching Mock Draft's PickLog.
             * Bounded height (max-h-96, inherited from PickLog itself) keeps
             * this from growing the sticky sidebar past the viewport on a long
             * draft.
             */}
            <PickLog
              picks={state.picks}
              teamCount={effectiveConfig.teamCount}
              yourTeamSlot={yourTeamSlot}
              playerById={playerById}
              emptyMessage="No picks logged yet."
            />
          </div>
        </div>
      )}
    </div>
  );
}
