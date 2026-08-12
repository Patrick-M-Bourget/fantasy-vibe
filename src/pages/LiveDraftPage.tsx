import { Link } from "react-router-dom";
import { DraftStatusPill } from "@/components/draft/DraftStatusPill";
import { LiveDraftBoard } from "@/components/draft/LiveDraftBoard";
import { hasSavedDraftConfig, useDraftConfig } from "@/lib/draftConfig";
import { pickNumberToRound, pickNumberToTeamSlot, useLiveDraftState } from "@/lib/draftState";

/**
 * Owns config/draft-state here (not inside LiveDraftBoard) specifically so
 * the "Round X, Pick Y -- on the clock" status can live next to the page
 * title instead of buried in the board's own toolbar -- everything
 * LiveDraftBoard still needs is threaded down as props rather than it
 * calling these hooks itself, so there's exactly one DraftState instance,
 * not two independent copies that could drift.
 */
export function LiveDraftPage() {
  // Same "no config set yet" inline prompt pattern as CheatSheetPage -- see
  // PRD.md's UI layout: navigation is never blocked, defaults still apply.
  const configured = hasSavedDraftConfig();

  const [config] = useDraftConfig();
  const { state, markDrafted, undo, reset, yourTeamSlot, yourRoster } = useLiveDraftState(config);
  const onTheClock = pickNumberToTeamSlot(state.currentPick, config.teamCount);
  const currentRound = pickNumberToRound(state.currentPick, config.teamCount);

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-display-lg leading-display-lg font-display-lg">Live Draft</h1>
        <DraftStatusPill
          round={currentRound}
          pick={state.currentPick}
          onTheClock={onTheClock}
          isYourTurn={onTheClock === yourTeamSlot}
        />
      </div>
      {!configured && (
        <p className="mt-2 text-body-sm leading-body-sm text-muted-foreground">
          Using default draft settings (12 teams, PPR).{" "}
          <Link to="/config" className="text-primary underline-offset-2 hover:underline">
            Set up your real draft in Config
          </Link>
          .
        </p>
      )}
      <div className="mt-6">
        <LiveDraftBoard
          config={config}
          state={state}
          markDrafted={markDrafted}
          undo={undo}
          reset={reset}
          yourTeamSlot={yourTeamSlot}
          yourRoster={yourRoster}
          onTheClock={onTheClock}
        />
      </div>
    </div>
  );
}
