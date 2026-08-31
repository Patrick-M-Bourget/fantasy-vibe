import { Link } from "react-router-dom";
import { DraftStatusPill } from "@/components/draft/DraftStatusPill";
import { LiveDraftBoard } from "@/components/draft/LiveDraftBoard";
import { PageHeader } from "@/components/shell/PageHeader";
import { hasSavedDraftConfig, useDraftConfig } from "@/lib/draftConfig";
import { pickNumberToRound, pickNumberToTeamSlot, useLiveDraftSessions } from "@/lib/draftState";

/**
 * Owns config/draft-state here (not inside LiveDraftBoard) specifically so
 * the "Round X, Pick Y -- on the clock" status can live next to the page
 * title instead of buried in the board's own toolbar -- everything
 * LiveDraftBoard still needs is threaded down as props rather than it
 * calling these hooks itself, so there's exactly one
 * `useLiveDraftSessions` instance, not two independent copies that could
 * drift.
 */
export function LiveDraftPage() {
  // Same "no config set yet" inline prompt pattern as CheatSheetPage -- see
  // PRD.md's UI layout: navigation is never blocked, defaults still apply.
  const configured = hasSavedDraftConfig();

  const [config] = useDraftConfig();
  const {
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
  } = useLiveDraftSessions(config);
  // The active session's OWN teamCount, not necessarily config.teamCount --
  // an older session can be frozen at a different team count than whatever
  // Config currently says for a *different* draft (see LiveDraftSession's
  // doc comment), and snake-order math has to use the count that draft
  // actually ran with.
  const onTheClock = pickNumberToTeamSlot(activeSession.state.currentPick, activeSession.teamCount);
  const currentRound = pickNumberToRound(activeSession.state.currentPick, activeSession.teamCount);

  return (
    <PageHeader
      title="Live Draft"
      action={
        // Same convention as Mock Draft's status pill -- "Round X, Pick Y"
        // only means something while the draft is still running.
        !complete && (
          <DraftStatusPill
            round={currentRound}
            pick={activeSession.state.currentPick}
            onTheClock={onTheClock}
            isYourTurn={onTheClock === yourTeamSlot}
          />
        )
      }
      description={
        !configured && (
          <>
            Using default draft settings (12 teams, PPR).{" "}
            <Link to="/config" className="text-primary underline-offset-2 hover:underline">
              Set up your real draft in Config
            </Link>
            .
          </>
        )
      }
    >
      <LiveDraftBoard
        config={config}
        sessions={sessions}
        activeSession={activeSession}
        switchToSession={switchToSession}
        startNewSession={startNewSession}
        deleteSession={deleteSession}
        markDrafted={markDrafted}
        undo={undo}
        yourTeamSlot={yourTeamSlot}
        yourRoster={yourRoster}
        complete={complete}
        onTheClock={onTheClock}
      />
    </PageHeader>
  );
}
