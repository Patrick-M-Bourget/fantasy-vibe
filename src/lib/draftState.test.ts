import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addPick,
  createEmptyDraftState,
  createLiveDraftSession,
  getLiveDraftSessions,
  hasActiveLiveDraftPicks,
  isDraftComplete,
  pickNumberToRound,
  pickNumberToTeamSlot,
  rosterIdsForTeamSlot,
  setLiveDraftSessions,
  undoLastPick,
  useLiveDraftSessions,
} from "@/lib/draftState";
import { DEFAULT_RECOMMENDATION_SETTINGS } from "@/lib/types";
import type { DraftConfig } from "@/lib/types";

function config(pickSlot: number, rounds = 15, teamCount = 12): DraftConfig {
  return {
    teamCount,
    pickSlot,
    scoringType: "ppr",
    rosterSlots: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, DST: 1, K: 1, BENCH: 6 },
    rounds,
    recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe("pickNumberToTeamSlot", () => {
  // Hand-computed, teamCount = 12 (even team count):
  // round 1 (picks 1-12) forward, round 2 (13-24) reverses, round 3 (25-36) forward again.
  it("handles round 1 (forward) for an even team count", () => {
    expect(pickNumberToTeamSlot(1, 12)).toBe(1);
    expect(pickNumberToTeamSlot(6, 12)).toBe(6);
    expect(pickNumberToTeamSlot(12, 12)).toBe(12);
  });

  it("handles round 2 (reversed) for an even team count", () => {
    expect(pickNumberToTeamSlot(13, 12)).toBe(12); // first pick of round 2 -> last team
    expect(pickNumberToTeamSlot(18, 12)).toBe(7);
    expect(pickNumberToTeamSlot(24, 12)).toBe(1); // last pick of round 2 -> first team
  });

  it("handles round 3 (forward again) for an even team count", () => {
    expect(pickNumberToTeamSlot(25, 12)).toBe(1);
    expect(pickNumberToTeamSlot(36, 12)).toBe(12);
  });

  // teamCount = 10 (a different even count, to make sure 12 isn't hardcoded anywhere).
  it("handles an even team count other than 12", () => {
    expect(pickNumberToTeamSlot(1, 10)).toBe(1);
    expect(pickNumberToTeamSlot(10, 10)).toBe(10);
    expect(pickNumberToTeamSlot(11, 10)).toBe(10);
    expect(pickNumberToTeamSlot(20, 10)).toBe(1);
    expect(pickNumberToTeamSlot(21, 10)).toBe(1);
  });

  // teamCount = 9 (odd team count) -- snake logic doesn't special-case parity
  // of teamCount itself, only parity of the round, so this should behave the
  // same shape: round 1 forward 1..9, round 2 reversed 9..1, round 3 forward.
  it("handles an odd team count", () => {
    expect(pickNumberToTeamSlot(1, 9)).toBe(1);
    expect(pickNumberToTeamSlot(9, 9)).toBe(9);
    expect(pickNumberToTeamSlot(10, 9)).toBe(9); // round 2 starts, reversed
    expect(pickNumberToTeamSlot(14, 9)).toBe(5);
    expect(pickNumberToTeamSlot(18, 9)).toBe(1); // last pick of round 2
    expect(pickNumberToTeamSlot(19, 9)).toBe(1); // round 3, forward again
  });
});

describe("pickNumberToRound", () => {
  it("computes the 1-indexed round for an even team count", () => {
    expect(pickNumberToRound(1, 12)).toBe(1);
    expect(pickNumberToRound(12, 12)).toBe(1);
    expect(pickNumberToRound(13, 12)).toBe(2);
    expect(pickNumberToRound(24, 12)).toBe(2);
    expect(pickNumberToRound(25, 12)).toBe(3);
  });

  it("computes the round for an odd team count (not evenly divisible into a real 16-round draft)", () => {
    expect(pickNumberToRound(9, 9)).toBe(1);
    expect(pickNumberToRound(10, 9)).toBe(2);
    expect(pickNumberToRound(18, 9)).toBe(2);
    expect(pickNumberToRound(19, 9)).toBe(3);
  });
});

describe("addPick / undoLastPick", () => {
  it("appends a pick with the current pickNumber and advances currentPick", () => {
    const empty = createEmptyDraftState(3);
    const afterOne = addPick(empty, "player-a", 1);
    expect(afterOne.picks).toEqual([{ pickNumber: 1, teamSlot: 1, playerId: "player-a" }]);
    expect(afterOne.currentPick).toBe(2);

    const afterTwo = addPick(afterOne, "player-b", 2);
    expect(afterTwo.picks).toEqual([
      { pickNumber: 1, teamSlot: 1, playerId: "player-a" },
      { pickNumber: 2, teamSlot: 2, playerId: "player-b" },
    ]);
    expect(afterTwo.currentPick).toBe(3);
  });

  it("undo pops the most recent pick and decrements currentPick", () => {
    const empty = createEmptyDraftState(3);
    const afterTwo = addPick(addPick(empty, "player-a", 1), "player-b", 2);

    const undone = undoLastPick(afterTwo);
    expect(undone.picks).toEqual([{ pickNumber: 1, teamSlot: 1, playerId: "player-a" }]);
    expect(undone.currentPick).toBe(2);
  });

  it("undo on an empty state is a no-op", () => {
    const empty = createEmptyDraftState(3);
    expect(undoLastPick(empty)).toEqual(empty);
  });
});

describe("isDraftComplete", () => {
  it("is false until teamCount * rounds picks exist", () => {
    const picks = createEmptyDraftState(1).picks; // []
    expect(isDraftComplete(picks, 12, 15)).toBe(false);
  });

  it("is true once picks.length reaches teamCount * rounds", () => {
    const teamCount = 12;
    const rounds = 15;
    let state = createEmptyDraftState(1);
    for (let i = 0; i < teamCount * rounds; i++) {
      state = addPick(state, `player-${i}`, (i % teamCount) + 1);
    }
    expect(isDraftComplete(state.picks, teamCount, rounds)).toBe(true);
  });

  it("ends independently of roster-slot totals -- an abbreviated draft (fewer rounds than a full roster) still completes", () => {
    // 8 rounds is well short of the 15-slot default roster construction
    // target -- rounds is its own number now, not derived from rosterSlots.
    const teamCount = 12;
    const rounds = 8;
    let state = createEmptyDraftState(1);
    for (let i = 0; i < teamCount * rounds; i++) {
      state = addPick(state, `player-${i}`, (i % teamCount) + 1);
    }
    expect(isDraftComplete(state.picks, teamCount, rounds)).toBe(true);
  });
});

describe("rosterIdsForTeamSlot", () => {
  it("filters picks to a single team slot, preserving draft order", () => {
    const picks = [
      { pickNumber: 1, teamSlot: 1, playerId: "a" },
      { pickNumber: 2, teamSlot: 2, playerId: "b" },
      { pickNumber: 3, teamSlot: 1, playerId: "c" },
    ];
    expect(rosterIdsForTeamSlot(picks, 1)).toEqual(["a", "c"]);
    expect(rosterIdsForTeamSlot(picks, 2)).toEqual(["b"]);
    expect(rosterIdsForTeamSlot(picks, 3)).toEqual([]);
  });
});

describe("getLiveDraftSessions / setLiveDraftSessions / hasActiveLiveDraftPicks", () => {
  it("auto-creates a single empty session seeded from config when nothing is stored", () => {
    const data = getLiveDraftSessions(config(5));
    expect(data.sessions).toHaveLength(1);
    expect(data.sessions[0].state).toEqual(createEmptyDraftState(5));
    expect(data.sessions[0].teamCount).toBe(12);
    expect(data.sessions[0].rounds).toBe(15);
    expect(data.activeSessionId).toBe(data.sessions[0].id);
  });

  it("setLiveDraftSessions persists, and getLiveDraftSessions reads it back exactly", () => {
    const session = createLiveDraftSession(config(4));
    const withPick = { ...session, state: addPick(session.state, "player-a", 4) };
    const data = { sessions: [withPick], activeSessionId: withPick.id };

    setLiveDraftSessions(data);

    expect(getLiveDraftSessions(config(4))).toEqual(data);
  });

  it("hasActiveLiveDraftPicks is false with nothing stored or an empty active session, true once the active session has a pick", () => {
    expect(hasActiveLiveDraftPicks()).toBe(false);

    const empty = createLiveDraftSession(config(4));
    setLiveDraftSessions({ sessions: [empty], activeSessionId: empty.id });
    expect(hasActiveLiveDraftPicks()).toBe(false);

    const withPick = { ...empty, state: addPick(empty.state, "player-a", 4) };
    setLiveDraftSessions({ sessions: [withPick], activeSessionId: withPick.id });
    expect(hasActiveLiveDraftPicks()).toBe(true);
  });

  it("only looks at the ACTIVE session -- a different, non-active session having picks doesn't count", () => {
    const activeEmpty = createLiveDraftSession(config(4));
    const other = createLiveDraftSession(config(6));
    const otherWithPicks = { ...other, state: addPick(other.state, "player-a", 6) };
    setLiveDraftSessions({
      sessions: [activeEmpty, otherWithPicks],
      activeSessionId: activeEmpty.id,
    });

    expect(hasActiveLiveDraftPicks()).toBe(false);
  });
});

describe("useLiveDraftSessions -- teamCount/rounds/pickSlot sync across remounts (regression)", () => {
  // The actual bug: Config and Live Draft are different routes, so this
  // hook fully unmounts while the user edits Config. On remount it loads
  // whatever was already persisted from an earlier session -- if the sync
  // check only compared "did config change since last render" (initialized
  // from the *current* config on mount), it would trivially see no change
  // and never notice the loaded session was stale. Reproduces that exact
  // sequence: persist an empty session seeded from one config (simulating
  // an earlier visit), then mount the hook fresh with a *different* config
  // (simulating the user having since changed it on the Config page).
  it("adopts the current config's teamCount/rounds/pickSlot on a fresh mount, even if a stale empty session was already persisted", () => {
    const stale = createLiveDraftSession(config(1, 10, 8));
    setLiveDraftSessions({ sessions: [stale], activeSessionId: stale.id });

    const { result } = renderHook(() => useLiveDraftSessions(config(5, 15, 12)));

    expect(result.current.activeSession.state.pickSlot).toBe(5);
    expect(result.current.activeSession.teamCount).toBe(12);
    expect(result.current.activeSession.rounds).toBe(15);
    expect(result.current.yourTeamSlot).toBe(5);
  });

  it("does NOT override once the active session has picks -- the FR2.5 lock's other half, now covering teamCount/rounds too", () => {
    const inProgress = createLiveDraftSession(config(1, 10, 8));
    const withPick = { ...inProgress, state: addPick(inProgress.state, "player-a", 1) };
    setLiveDraftSessions({ sessions: [withPick], activeSessionId: withPick.id });

    const { result } = renderHook(() => useLiveDraftSessions(config(5, 15, 12)));

    // A real draft is in progress at teamCount 8 / pickSlot 1 -- DraftConfigForm
    // blocks editing config.teamCount/pickSlot once the active session has
    // picks, but this hook shouldn't trust that alone; it must not silently
    // reattribute an in-progress draft's picks to a different team/league
    // size even if config disagrees.
    expect(result.current.activeSession.state.pickSlot).toBe(1);
    expect(result.current.activeSession.teamCount).toBe(8);
    expect(result.current.activeSession.rounds).toBe(10);
    expect(result.current.yourTeamSlot).toBe(1);
  });
});

describe("useLiveDraftSessions -- startNewSession / switchToSession / deleteSession", () => {
  it("startNewSession creates a fresh empty session and switches to it, keeping the old session's picks intact", () => {
    const { result } = renderHook(() => useLiveDraftSessions(config(5)));

    act(() => {
      result.current.markDrafted("player-a", 5);
    });
    const firstSessionId = result.current.activeSession.id;
    expect(result.current.activeSession.state.picks).toHaveLength(1);

    act(() => {
      result.current.startNewSession();
    });

    expect(result.current.sessions).toHaveLength(2);
    expect(result.current.activeSession.id).not.toBe(firstSessionId);
    expect(result.current.activeSession.state.picks).toHaveLength(0);

    const firstSession = result.current.sessions.find((s) => s.id === firstSessionId);
    expect(firstSession?.state.picks).toHaveLength(1);
  });

  it("switchToSession makes the given session active again, fully re-enterable (more picks can still be added)", () => {
    const { result } = renderHook(() => useLiveDraftSessions(config(5)));

    act(() => {
      result.current.markDrafted("player-a", 5);
    });
    const firstSessionId = result.current.activeSession.id;

    act(() => {
      result.current.startNewSession();
    });
    expect(result.current.activeSession.id).not.toBe(firstSessionId);

    act(() => {
      result.current.switchToSession(firstSessionId);
    });
    expect(result.current.activeSession.id).toBe(firstSessionId);

    act(() => {
      result.current.markDrafted("player-b", 6);
    });
    expect(result.current.activeSession.state.picks).toHaveLength(2);
  });

  it("switchToSession is a no-op for an id that doesn't exist", () => {
    const { result } = renderHook(() => useLiveDraftSessions(config(5)));
    const activeId = result.current.activeSession.id;

    act(() => {
      result.current.switchToSession("does-not-exist");
    });

    expect(result.current.activeSession.id).toBe(activeId);
  });

  it("deleteSession removes a session and, if it was active, switches to the next-newest remaining one", () => {
    const { result } = renderHook(() => useLiveDraftSessions(config(5)));
    const firstSessionId = result.current.activeSession.id;

    act(() => {
      result.current.startNewSession();
    });
    const secondSessionId = result.current.activeSession.id;
    expect(result.current.sessions).toHaveLength(2);

    act(() => {
      result.current.deleteSession(secondSessionId);
    });

    expect(result.current.sessions).toHaveLength(1);
    expect(result.current.activeSession.id).toBe(firstSessionId);
  });

  it("deleting the only session leaves a fresh empty one in its place -- Live Draft always has an active session to show", () => {
    const { result } = renderHook(() => useLiveDraftSessions(config(5)));
    const onlySessionId = result.current.activeSession.id;

    act(() => {
      result.current.deleteSession(onlySessionId);
    });

    expect(result.current.sessions).toHaveLength(1);
    expect(result.current.activeSession.id).not.toBe(onlySessionId);
    expect(result.current.activeSession.state.picks).toHaveLength(0);
  });
});

describe("useLiveDraftSessions -- complete", () => {
  // Live Draft previously had no end condition at all -- these cover the
  // new one, computed against the ACTIVE session's own frozen
  // teamCount/rounds (not necessarily today's live config.rounds -- see
  // the sync-lock tests above), and still a derived flag (recomputed every
  // render from the active session's picks), not a one-way latch set once
  // and kept.
  it("is false with no picks", () => {
    const { result } = renderHook(() => useLiveDraftSessions(config(1, 2)));
    expect(result.current.complete).toBe(false);
  });

  it("becomes true once teamCount * rounds picks exist", () => {
    const { result } = renderHook(() => useLiveDraftSessions(config(1, 1))); // 1 round, teamCount 12

    act(() => {
      for (let slot = 1; slot <= 12; slot++) {
        result.current.markDrafted(`player-${slot}`, slot);
      }
    });

    expect(result.current.complete).toBe(true);
  });

  it("undo from a complete state goes back to incomplete", () => {
    const { result } = renderHook(() => useLiveDraftSessions(config(1, 1)));

    act(() => {
      for (let slot = 1; slot <= 12; slot++) {
        result.current.markDrafted(`player-${slot}`, slot);
      }
    });
    expect(result.current.complete).toBe(true);

    act(() => {
      result.current.undo();
    });

    expect(result.current.complete).toBe(false);
  });

  it("raising config.rounds does NOT un-stick an already-complete session -- rounds is frozen per-session once it has picks (see LiveDraftSession's doc comment)", () => {
    const { result, rerender } = renderHook(
      ({ rounds }: { rounds: number }) => useLiveDraftSessions(config(1, rounds)),
      { initialProps: { rounds: 1 } },
    );

    act(() => {
      for (let slot = 1; slot <= 12; slot++) {
        result.current.markDrafted(`player-${slot}`, slot);
      }
    });
    expect(result.current.complete).toBe(true);

    rerender({ rounds: 2 });

    expect(result.current.complete).toBe(true);
    expect(result.current.activeSession.rounds).toBe(1);
  });
});
