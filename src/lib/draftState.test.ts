import { beforeEach, describe, expect, it } from "vitest";
import {
  addPick,
  createEmptyDraftState,
  getLiveDraftState,
  hasLiveDraftPicks,
  pickNumberToTeamSlot,
  rosterIdsForTeamSlot,
  setLiveDraftState,
  undoLastPick,
} from "@/lib/draftState";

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
