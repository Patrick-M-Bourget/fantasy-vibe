import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  clearMockDraftState,
  getMockDraftState,
  isMockDraftComplete,
  setMockDraftState,
  totalRosterSize,
  useMockDraftState,
} from "@/lib/mockDraftState";
import { createEmptyDraftState, addPick } from "@/lib/draftState";
import type { RosterSlots } from "@/lib/types";

const ROSTER_SLOTS: RosterSlots = { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, DST: 1, K: 1, BENCH: 6 };

beforeEach(() => {
  localStorage.clear();
});

describe("totalRosterSize", () => {
  it("sums every slot, named + FLEX + BENCH", () => {
    expect(totalRosterSize(ROSTER_SLOTS)).toBe(1 + 2 + 2 + 1 + 1 + 1 + 1 + 6);
  });
});

describe("isMockDraftComplete", () => {
  it("is false until every team has a full roster", () => {
    const picks = createEmptyDraftState(1).picks; // []
    expect(isMockDraftComplete(picks, 12, ROSTER_SLOTS)).toBe(false);
  });

  it("is true once picks.length reaches teamCount * rosterSize", () => {
    const rosterSize = totalRosterSize(ROSTER_SLOTS);
    const teamCount = 12;
    let state = createEmptyDraftState(1);
    for (let i = 0; i < teamCount * rosterSize; i++) {
      state = addPick(state, `player-${i}`, (i % teamCount) + 1);
    }
    expect(isMockDraftComplete(state.picks, teamCount, ROSTER_SLOTS)).toBe(true);
  });
});

describe("localStorage round trip", () => {
  it("getMockDraftState returns null when nothing is stored -- no fallback, unlike Live Draft", () => {
    expect(getMockDraftState()).toBeNull();
  });

  it("setMockDraftState persists, and getMockDraftState reads it back exactly", () => {
    const state = addPick(createEmptyDraftState(4), "player-a", 4);
    setMockDraftState(state);
    expect(getMockDraftState()).toEqual(state);
  });

  it("clearMockDraftState removes the persisted run", () => {
    setMockDraftState(addPick(createEmptyDraftState(4), "player-a", 4));
    clearMockDraftState();
    expect(getMockDraftState()).toBeNull();
  });
});

describe("useMockDraftState", () => {
  it("starts with state === null when nothing is persisted -- the setup screen", () => {
    const { result } = renderHook(() => useMockDraftState());
    expect(result.current.state).toBeNull();
  });

  it("startRun creates an empty run at the given pick slot, regardless of anything else", () => {
    const { result } = renderHook(() => useMockDraftState());

    act(() => {
      result.current.startRun(7);
    });

    expect(result.current.state).toEqual(createEmptyDraftState(7));
  });

  it("markDrafted is a no-op before a run has started (state is null)", () => {
    const { result } = renderHook(() => useMockDraftState());

    act(() => {
      result.current.markDrafted("player-a", 1);
    });

    expect(result.current.state).toBeNull();
  });

  it("markDrafted appends a pick once a run exists", () => {
    const { result } = renderHook(() => useMockDraftState());

    act(() => {
      result.current.startRun(3);
    });
    act(() => {
      result.current.markDrafted("player-a", 3);
    });

    expect(result.current.state?.picks).toEqual([
      { pickNumber: 1, teamSlot: 3, playerId: "player-a" },
    ]);
  });

  it("reset clears back to null (setup), and persists that clear", () => {
    const { result } = renderHook(() => useMockDraftState());

    act(() => {
      result.current.startRun(3);
    });
    act(() => {
      result.current.markDrafted("player-a", 3);
    });
    act(() => {
      result.current.reset();
    });

    expect(result.current.state).toBeNull();
    expect(getMockDraftState()).toBeNull();
  });

  it("persists a started run so a fresh mount picks it back up", () => {
    const { result, unmount } = renderHook(() => useMockDraftState());
    act(() => {
      result.current.startRun(5);
    });
    act(() => {
      result.current.markDrafted("player-a", 5);
    });
    unmount();

    const { result: remounted } = renderHook(() => useMockDraftState());
    expect(remounted.current.state?.pickSlot).toBe(5);
    expect(remounted.current.state?.picks).toHaveLength(1);
  });
});
