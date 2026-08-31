import { useCallback, useEffect, useState } from "react";
import type { DraftConfig, DraftPick, DraftState } from "@/lib/types";

/**
 * `DraftState` persistence for the Live Draft Copilot (FR2.1/FR2.2/FR2.5).
 * Mock Draft (Phase 3) gets its own independent `mockDraftState` key -- see
 * IMPLEMENTATION_PLAN.md's data model section and `.agent/instructions.md`'s
 * Persistence rules: starting a mock draft must never touch this key.
 */
const LIVE_DRAFT_STATE_KEY = "liveDraftState";

export function createEmptyDraftState(pickSlot: number): DraftState {
  return { pickSlot, picks: [], currentPick: 1 };
}

export function isDraftPick(value: unknown): value is DraftPick {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as DraftPick).pickNumber === "number" &&
    typeof (value as DraftPick).teamSlot === "number" &&
    typeof (value as DraftPick).playerId === "string"
  );
}

function readRawState(): DraftState | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LIVE_DRAFT_STATE_KEY);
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

/** Reads the persisted `liveDraftState`, falling back to an empty state seeded from `fallbackPickSlot`. */
export function getLiveDraftState(fallbackPickSlot: number): DraftState {
  return readRawState() ?? createEmptyDraftState(fallbackPickSlot);
}

export function setLiveDraftState(state: DraftState): void {
  try {
    localStorage.setItem(LIVE_DRAFT_STATE_KEY, JSON.stringify(state));
  } catch {
    // localStorage unavailable/full -- degrade to in-memory-only for this
    // session, same as draftConfig.ts / sleeper.ts.
  }
}

/**
 * Whether `liveDraftState` currently has any picks -- the single source of
 * truth `DraftConfigForm` reads to lock `teamCount`/`pickSlot` (FR2.5).
 */
export function hasLiveDraftPicks(): boolean {
  const state = readRawState();
  return state !== null && state.picks.length > 0;
}

/**
 * Pure snake-order math: which team slot (1..teamCount) is on the clock for
 * a given overall pick number. Round 1 (picks 1..teamCount) goes left to
 * right (slot = position in round); round 2 reverses (teamCount..1); round 3
 * goes forward again; etc. Exported and independently unit-tested
 * (draftState.test.ts) -- per IMPLEMENTATION_PLAN.md's verification section,
 * an off-by-one here would silently mis-attribute every even round.
 */
export function pickNumberToTeamSlot(pickNumber: number, teamCount: number): number {
  const zeroIndexedPick = pickNumber - 1;
  const round = Math.floor(zeroIndexedPick / teamCount); // 0-indexed round number
  const positionInRound = zeroIndexedPick % teamCount; // 0-indexed position within the round
  const roundReversed = round % 2 === 1; // even rounds (2, 4, ...) reverse
  return roundReversed ? teamCount - positionInRound : positionInRound + 1;
}

/** Pure: 1-indexed round number for a given overall pick number. Picks 1..teamCount are round 1, etc. */
export function pickNumberToRound(pickNumber: number, teamCount: number): number {
  return Math.floor((pickNumber - 1) / teamCount) + 1;
}

/**
 * Pure: appends a `DraftPick` for the current `currentPick` number and
 * advances it. `picks` stays an ordered array (never a Map) so this and
 * `undoLastPick` are both trivial appends/pops.
 */
export function addPick(state: DraftState, playerId: string, teamSlot: number): DraftState {
  const pick: DraftPick = { pickNumber: state.currentPick, teamSlot, playerId };
  return { ...state, picks: [...state.picks, pick], currentPick: state.currentPick + 1 };
}

/** Pure: pops the most recent `DraftPick` and decrements `currentPick`. No-op if there are no picks. */
export function undoLastPick(state: DraftState): DraftState {
  if (state.picks.length === 0) return state;
  return { ...state, picks: state.picks.slice(0, -1), currentPick: state.currentPick - 1 };
}

/** Derived view: playerIds drafted by a given team slot, in draft order. */
export function rosterIdsForTeamSlot(picks: DraftPick[], teamSlot: number): string[] {
  return picks.filter((pick) => pick.teamSlot === teamSlot).map((pick) => pick.playerId);
}

/**
 * Whether the draft has run its configured number of rounds -- every team
 * gets exactly one pick per round in snake order, so `teamCount * rounds` is
 * the total pick count at which it's over. Shared by Live Draft and Mock
 * Draft (previously Mock Draft alone had an end condition, derived from
 * `rosterSlots` totals rather than a real round count -- see
 * `DraftConfig.rounds`'s doc comment).
 */
export function isDraftComplete(picks: DraftPick[], teamCount: number, rounds: number): boolean {
  return picks.length >= teamCount * rounds;
}

export interface LiveDraftStateActions {
  state: DraftState;
  /** FR2.1: mark any player as drafted by any team -- always allowed regardless of whose turn it is. */
  markDrafted: (playerId: string, teamSlot: number) => void;
  /** FR2.2: pop the most recent pick. */
  undo: () => void;
  /** Wipes every pick and restarts at pick 1 -- for restarting a draft from scratch. */
  reset: () => void;
  yourTeamSlot: number;
  /** Derived from `picks` filtered to `teamSlot === yourTeamSlot`, not separately tracked state. */
  yourRoster: string[];
  /**
   * `isDraftComplete` against `config.rounds` -- Live Draft previously had no
   * end condition at all. Still editable via `undo`/a larger `rounds` value,
   * so this is a derived flag, not a one-way latch.
   */
  complete: boolean;
}

/**
 * React hook wrapping the pure functions above + localStorage persistence,
 * matching `draftConfig.ts`'s `useDraftConfig` pattern. `config.pickSlot`
 * seeds `DraftState.pickSlot` on first load and stays synced to it while no
 * picks exist -- once `liveDraftState` has picks, `DraftConfigForm` blocks
 * editing `pickSlot` entirely (FR2.5), so the sync becomes a no-op by then.
 */
export function useLiveDraftState(config: DraftConfig): LiveDraftStateActions {
  const [state, setState] = useState<DraftState>(() => getLiveDraftState(config.pickSlot));

  // FR2.5: auto-save to localStorage on every change. A plain effect writing
  // to an external system (not a setState-in-effect), so it runs after every
  // render where `state` changed, covering markDrafted/undo/the pickSlot sync
  // below in one place.
  useEffect(() => {
    setLiveDraftState(state);
  }, [state]);

  // Keeps DraftState.pickSlot synced to DraftConfig.pickSlot while no picks
  // exist yet -- compared directly against `state.pickSlot` every render
  // (not "did config.pickSlot change since last render"), so this also
  // catches the case where Config was edited on a *different page* (Config
  // and Live Draft are different routes -- this hook fully unmounts while
  // on /config) and this component then mounts fresh, loading whatever
  // pickSlot happened to already be in localStorage from an earlier empty
  // session. A "did the prop change" comparison initialized from the
  // current config would miss that entirely, since on a fresh mount it
  // trivially matches the current config from the start -- the bug this
  // replaces. Adjusted during render, not a setState-in-effect.
  if (state.picks.length === 0 && state.pickSlot !== config.pickSlot) {
    setState((prev) => ({ ...prev, pickSlot: config.pickSlot }));
  }

  const markDrafted = useCallback((playerId: string, teamSlot: number) => {
    setState((prev) => addPick(prev, playerId, teamSlot));
  }, []);

  const undo = useCallback(() => {
    setState((prev) => undoLastPick(prev));
  }, []);

  const reset = useCallback(() => {
    setState(createEmptyDraftState(config.pickSlot));
  }, [config.pickSlot]);

  const yourTeamSlot = state.pickSlot;
  const yourRoster = rosterIdsForTeamSlot(state.picks, yourTeamSlot);
  const complete = isDraftComplete(state.picks, config.teamCount, config.rounds);

  return { state, markDrafted, undo, reset, yourTeamSlot, yourRoster, complete };
}
