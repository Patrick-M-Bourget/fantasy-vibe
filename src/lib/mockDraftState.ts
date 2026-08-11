import { useCallback, useEffect, useState } from "react";
import { addPick, createEmptyDraftState, isDraftPick } from "@/lib/draftState";
import type { DraftPick, DraftState, RosterSlots } from "@/lib/types";

/**
 * `DraftState` persistence for the Mock Draft Simulator (FR3.2/FR3.3) --
 * its own localStorage key, entirely independent of `liveDraftState`. See
 * IMPLEMENTATION_PLAN.md's data model section: Live Draft and Mock Draft are
 * two independent `DraftState` instances.
 */
const MOCK_DRAFT_STATE_KEY = "mockDraftState";

function readRawMockState(): DraftState | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(MOCK_DRAFT_STATE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DraftState>;
    if (
      typeof parsed.pickSlot !== "number" ||
      typeof parsed.currentPick !== "number" ||
      !Array.isArray(parsed.picks) ||
      !parsed.picks.every(isDraftPick)
    ) {
      return null;
    }
    return { pickSlot: parsed.pickSlot, picks: parsed.picks, currentPick: parsed.currentPick };
  } catch {
    return null;
  }
}

/** No fallback -- unlike Live Draft, `null` is a real, meaningful state here: "no run started yet, show setup." */
export function getMockDraftState(): DraftState | null {
  return readRawMockState();
}

export function setMockDraftState(state: DraftState): void {
  try {
    localStorage.setItem(MOCK_DRAFT_STATE_KEY, JSON.stringify(state));
  } catch {
    // localStorage unavailable/full -- degrade to in-memory-only for this session, same as draftState.ts.
  }
}

export function clearMockDraftState(): void {
  try {
    localStorage.removeItem(MOCK_DRAFT_STATE_KEY);
  } catch {
    // ignore -- matches the fire-and-forget error handling of the write path above
  }
}

/** Total roster size (all named slots + FLEX + BENCH) -- one team's full roster count. */
export function totalRosterSize(rosterSlots: RosterSlots): number {
  return Object.values(rosterSlots).reduce((sum, count) => sum + count, 0);
}

/** FR3.3: the draft ends when every team has a full roster, named slots + FLEX + BENCH included. */
export function isMockDraftComplete(
  picks: DraftPick[],
  teamCount: number,
  rosterSlots: RosterSlots,
): boolean {
  return picks.length >= teamCount * totalRosterSize(rosterSlots);
}

export interface MockDraftStateActions {
  /** `null` = no run started yet (or explicitly reset) -- render the setup screen. */
  state: DraftState | null;
  /**
   * Explicit action, not an automatic sync -- Mock Draft's pick-slot is a
   * deliberate **per-run** choice (PRD.md: "practicing from slot 1 one run
   * and slot 12 the next is the actual point of a mock simulator"), never
   * auto-adopted from `DraftConfig.pickSlot` the way Live Draft's is. This
   * is what sidesteps the "did the source change" remount bug documented in
   * `.agent/memory/lessons.md` for this exact spot: there's no continuous
   * sync to get wrong when the pick-slot is only ever set by one explicit
   * user action, never re-derived from a prop on every render/mount.
   */
  startRun: (pickSlot: number) => void;
  /** Always attributes to the given team slot -- used both for your own pick and, from the bot-driving effect, for opponents. */
  markDrafted: (playerId: string, teamSlot: number) => void;
  /** Clears the run entirely, back to the setup screen -- not an "undo one pick," a full restart. */
  reset: () => void;
}

/**
 * React hook wrapping the pure functions above + localStorage persistence.
 * Deliberately much simpler than `useLiveDraftState`: no config-sync effect,
 * because there's nothing to keep in sync -- see `startRun`'s doc comment.
 */
export function useMockDraftState(): MockDraftStateActions {
  const [state, setState] = useState<DraftState | null>(() => getMockDraftState());

  useEffect(() => {
    if (state) {
      setMockDraftState(state);
    } else {
      clearMockDraftState();
    }
  }, [state]);

  const startRun = useCallback((pickSlot: number) => {
    setState(createEmptyDraftState(pickSlot));
  }, []);

  const markDrafted = useCallback((playerId: string, teamSlot: number) => {
    setState((prev) => (prev ? addPick(prev, playerId, teamSlot) : prev));
  }, []);

  const reset = useCallback(() => {
    setState(null);
  }, []);

  return { state, startRun, markDrafted, reset };
}
