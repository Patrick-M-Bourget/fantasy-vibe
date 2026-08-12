import { DraftStatusPill } from "@/components/draft/DraftStatusPill";
import { MockDraftSimulator } from "@/components/draft/MockDraftSimulator";
import { useDraftConfig } from "@/lib/draftConfig";
import { pickNumberToRound, pickNumberToTeamSlot } from "@/lib/draftState";
import { isMockDraftComplete, useMockDraftState } from "@/lib/mockDraftState";

/**
 * Owns config/mock-draft-state here (not inside MockDraftSimulator), same
 * reasoning -- and same architecture -- as LiveDraftPage: the "Round X, Pick
 * Y -- on the clock" status lives next to the page title via the shared
 * `DraftStatusPill`, instead of Mock Draft's previous bordered pill sitting
 * next to its reset button, unrelated to the title entirely. Everything
 * MockDraftSimulator still needs is threaded down as props, so there's
 * exactly one mock-draft-state instance, not two independent copies.
 */
export function MockDraftPage() {
  const [config] = useDraftConfig();
  const { state, startRun, markDrafted, reset } = useMockDraftState();

  const complete = state
    ? isMockDraftComplete(state.picks, config.teamCount, config.rosterSlots)
    : false;
  const onTheClock = state ? pickNumberToTeamSlot(state.currentPick, config.teamCount) : null;
  const currentRound = state ? pickNumberToRound(state.currentPick, config.teamCount) : null;
  const isYourTurn = state !== null && onTheClock === state.pickSlot;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-display-lg leading-display-lg font-display-lg">Mock Draft</h1>
        {/* No status once setup hasn't started yet, or once the run is finished -- "Round X, Pick Y" only means something mid-run. */}
        {state && !complete && onTheClock !== null && currentRound !== null && (
          <DraftStatusPill
            round={currentRound}
            pick={state.currentPick}
            onTheClock={onTheClock}
            isYourTurn={isYourTurn}
          />
        )}
      </div>
      <div className="mt-6">
        <MockDraftSimulator
          config={config}
          state={state}
          startRun={startRun}
          markDrafted={markDrafted}
          reset={reset}
          complete={complete}
          isYourTurn={isYourTurn}
        />
      </div>
    </div>
  );
}
