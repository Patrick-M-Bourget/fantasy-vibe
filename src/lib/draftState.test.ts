import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  addPick,
  createEmptyDraftState,
  getLiveDraftState,
  hasLiveDraftPicks,
  isDraftComplete,
  pickNumberToRound,
  pickNumberToTeamSlot,
  rosterIdsForTeamSlot,
  setLiveDraftState,
  undoLastPick,
  useLiveDraftState,
} from "@/lib/draftState";
import { DEFAULT_RECOMMENDATION_SETTINGS } from "@/lib/types";
import type { DraftConfig } from "@/lib/types";

function config(pickSlot: number, rounds = 15): DraftConfig {
  return {
    teamCount: 12,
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

describe("localStorage round trip", () => {
  it("getLiveDraftState falls back to an empty state seeded from the given pickSlot when nothing is stored", () => {
    expect(getLiveDraftState(5)).toEqual(createEmptyDraftState(5));
  });

  it("setLiveDraftState persists, and getLiveDraftState reads it back exactly", () => {
    const state = addPick(createEmptyDraftState(4), "player-a", 4);
    setLiveDraftState(state);
    expect(getLiveDraftState(4)).toEqual(state);
  });

  it("hasLiveDraftPicks is false with nothing stored or an empty state, true once a pick exists", () => {
    expect(hasLiveDraftPicks()).toBe(false);

    setLiveDraftState(createEmptyDraftState(4));
    expect(hasLiveDraftPicks()).toBe(false);

    setLiveDraftState(addPick(createEmptyDraftState(4), "player-a", 4));
    expect(hasLiveDraftPicks()).toBe(true);
  });
});

describe("useLiveDraftState -- pickSlot sync across remounts (regression)", () => {
  // The actual bug: Config and Live Draft are different routes, so this
  // hook fully unmounts while the user edits pickSlot on /config. On
  // remount it loads whatever was already in localStorage from an earlier
  // empty session -- if the sync check only compared "did config.pickSlot
  // change since last render" (initialized from the *current* config on
  // mount), it would trivially see no change and never notice the loaded
  // state's pickSlot was stale. Reproduces that exact sequence: persist an
  // empty state at pickSlot 1 (simulating an earlier visit), then mount the
  // hook fresh with a *different* config.pickSlot (simulating the user
  // having since changed it on the Config page).
  it("adopts the current config.pickSlot on a fresh mount, even if a stale empty state was already persisted", () => {
    setLiveDraftState(createEmptyDraftState(1));

    const { result } = renderHook(() => useLiveDraftState(config(5)));

    expect(result.current.state.pickSlot).toBe(5);
    expect(result.current.yourTeamSlot).toBe(5);
  });

  it("does NOT override pickSlot once picks exist -- the FR2.5 lock's other half", () => {
    setLiveDraftState(addPick(createEmptyDraftState(1), "player-a", 1));

    const { result } = renderHook(() => useLiveDraftState(config(5)));

    // A real draft is in progress at pickSlot 1 -- DraftConfigForm blocks
    // editing config.pickSlot once picks exist, but this hook shouldn't
    // trust that alone; it must not silently reattribute an in-progress
    // draft's picks to a different team even if config disagrees.
    expect(result.current.state.pickSlot).toBe(1);
    expect(result.current.yourTeamSlot).toBe(1);
  });
});

describe("useLiveDraftState -- reset", () => {
  it("wipes every pick and restarts at pick 1, keeping the current config.pickSlot", () => {
    setLiveDraftState(addPick(addPick(createEmptyDraftState(5), "player-a", 5), "player-b", 6));

    const { result } = renderHook(() => useLiveDraftState(config(5)));
    expect(result.current.state.picks).toHaveLength(2);

    act(() => {
      result.current.reset();
    });

    expect(result.current.state).toEqual(createEmptyDraftState(5));
    expect(getLiveDraftState(5)).toEqual(createEmptyDraftState(5));
  });
});

describe("useLiveDraftState -- complete", () => {
  // Live Draft previously had no end condition at all -- these cover the
  // new one, including that it's a derived flag (recomputed from
  // config.rounds every render), not a one-way latch set once and kept.
  it("is false with no picks", () => {
    const { result } = renderHook(() => useLiveDraftState(config(1, 2)));
    expect(result.current.complete).toBe(false);
  });

  it("becomes true once teamCount * rounds picks exist", () => {
    const { result } = renderHook(() => useLiveDraftState(config(1, 1))); // 1 round, teamCount 12

    act(() => {
      for (let slot = 1; slot <= 12; slot++) {
        result.current.markDrafted(`player-${slot}`, slot);
      }
    });

    expect(result.current.complete).toBe(true);
  });

  it("undo from a complete state goes back to incomplete", () => {
    const { result } = renderHook(() => useLiveDraftState(config(1, 1)));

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

  it("raising config.rounds un-sticks an already-complete draft", () => {
    const { result, rerender } = renderHook(({ rounds }: { rounds: number }) => useLiveDraftState(config(1, rounds)), {
      initialProps: { rounds: 1 },
    });

    act(() => {
      for (let slot = 1; slot <= 12; slot++) {
        result.current.markDrafted(`player-${slot}`, slot);
      }
    });
    expect(result.current.complete).toBe(true);

    rerender({ rounds: 2 });

    expect(result.current.complete).toBe(false);
  });
});
