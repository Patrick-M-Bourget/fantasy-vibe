import { useCallback, useEffect, useState } from "react";
import type { DraftConfig, DraftPick, DraftState, LiveDraftSession } from "@/lib/types";
import { formatTimestamp } from "@/lib/utils";

/**
 * `LiveDraftSession[]` persistence for the Live Draft Copilot (FR2.1/FR2.2/
 * FR2.5) -- Live Draft supports multiple independently-resumable named
 * drafts (see `LiveDraftSession`'s own doc comment), unlike Mock Draft's
 * single disposable `mockDraftState` run (its own key, untouched here --
 * see IMPLEMENTATION_PLAN.md's data model section and
 * `.agent/instructions.md`'s Persistence rules).
 */
const LIVE_DRAFT_SESSIONS_KEY = "liveDraftSessions";
/** Pre-multi-session shape (a single `DraftState`, no sessions) -- migrated into a one-session list the first time this module reads storage after upgrading, then removed. */
const LEGACY_LIVE_DRAFT_STATE_KEY = "liveDraftState";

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

function isLiveDraftSession(value: unknown): value is LiveDraftSession {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<LiveDraftSession>;
  const state = v.state as Partial<DraftState> | undefined;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    typeof v.createdAt === "string" &&
    typeof v.teamCount === "number" &&
    typeof v.rounds === "number" &&
    typeof state === "object" &&
    state !== null &&
    typeof state.pickSlot === "number" &&
    typeof state.currentPick === "number" &&
    Array.isArray(state.picks) &&
    state.picks.every(isDraftPick)
  );
}

/** A fresh, empty, independently-named session -- `name`/`createdAt` from "now," `teamCount`/`rounds`/`pickSlot` from the live `DraftConfig` at creation time (and still syncable to it until this session's first pick -- see `LiveDraftSession`'s doc comment). */
export function createLiveDraftSession(config: DraftConfig): LiveDraftSession {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    name: formatTimestamp(now),
    createdAt: now,
    teamCount: config.teamCount,
    rounds: config.rounds,
    state: createEmptyDraftState(config.pickSlot),
  };
}

interface LiveDraftSessionsData {
  sessions: LiveDraftSession[];
  activeSessionId: string | null;
}

/**
 * One-time migration from the pre-multi-session shape: wraps whatever
 * `liveDraftState` held into a single named session, then removes that key
 * so this never runs again. `teamCount`/`rounds` weren't recorded back
 * then, so `fallbackConfig` (the live `DraftConfig` at migration time) is
 * the best available guess for what that in-progress draft was actually
 * using. Returns `null` if there was nothing valid to migrate (a genuinely
 * new install, or already migrated).
 */
function migrateLegacyLiveDraftState(fallbackConfig: DraftConfig): LiveDraftSession | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LEGACY_LIVE_DRAFT_STATE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let migrated: LiveDraftSession | null = null;
  try {
    const parsed = JSON.parse(raw) as Partial<DraftState>;
    if (
      typeof parsed.pickSlot === "number" &&
      typeof parsed.currentPick === "number" &&
      Array.isArray(parsed.picks) &&
      parsed.picks.every(isDraftPick)
    ) {
      const now = new Date().toISOString();
      migrated = {
        id: crypto.randomUUID(),
        name: formatTimestamp(now),
        createdAt: now,
        teamCount: fallbackConfig.teamCount,
        rounds: fallbackConfig.rounds,
        state: { pickSlot: parsed.pickSlot, picks: parsed.picks, currentPick: parsed.currentPick },
      };
    }
  } catch {
    // malformed -- nothing to migrate, fall through to removing the key anyway
  }

  try {
    localStorage.removeItem(LEGACY_LIVE_DRAFT_STATE_KEY);
  } catch {
    // best-effort cleanup only -- not finding a valid migration is the
    // important outcome above; failing to delete a leftover key isn't fatal.
  }
  return migrated;
}

function readPersisted(): LiveDraftSessionsData | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LIVE_DRAFT_SESSIONS_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<LiveDraftSessionsData>;
    if (!Array.isArray(parsed.sessions) || !parsed.sessions.every(isLiveDraftSession)) return null;
    return {
      sessions: parsed.sessions,
      activeSessionId: typeof parsed.activeSessionId === "string" ? parsed.activeSessionId : null,
    };
  } catch {
    return null;
  }
}

function writePersisted(data: LiveDraftSessionsData): void {
  try {
    localStorage.setItem(LIVE_DRAFT_SESSIONS_KEY, JSON.stringify(data));
  } catch {
    // localStorage unavailable/full -- degrade to in-memory-only for this
    // session, same as draftConfig.ts / sleeper.ts.
  }
}

/**
 * Reads persisted live-draft sessions, migrating the legacy single-draft
 * shape once if found, and auto-creating a first empty session if there's
 * genuinely nothing yet (a brand-new install) -- Live Draft always has an
 * active session to show, the same guarantee `createEmptyDraftState`'s
 * fallback gave before sessions existed.
 */
export function getLiveDraftSessions(config: DraftConfig): LiveDraftSessionsData {
  const existing = readPersisted();
  if (existing) return existing;

  const migrated = migrateLegacyLiveDraftState(config);
  const initialSession = migrated ?? createLiveDraftSession(config);
  const data: LiveDraftSessionsData = { sessions: [initialSession], activeSessionId: initialSession.id };
  writePersisted(data);
  return data;
}

export function setLiveDraftSessions(data: LiveDraftSessionsData): void {
  writePersisted(data);
}

/**
 * Whether the CURRENTLY ACTIVE session has any picks -- what
 * `DraftConfigForm` reads to lock `teamCount`/`pickSlot` (FR2.5). A
 * *different*, non-active session having picks doesn't lock anything --
 * switching to (or starting) an empty session un-locks Config again, since
 * locking exists to protect whichever draft you're actively adding picks
 * to, not every draft you've ever saved.
 */
export function hasActiveLiveDraftPicks(): boolean {
  const data = readPersisted();
  if (!data) return false;
  const active = data.sessions.find((s) => s.id === data.activeSessionId);
  return !!active && active.state.picks.length > 0;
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

export interface LiveDraftSessionsActions {
  /** Newest-first, for the session switcher. */
  sessions: LiveDraftSession[];
  activeSession: LiveDraftSession;
  /** No-op if `id` isn't a session that actually exists. */
  switchToSession: (id: string) => void;
  /**
   * Creates a new, empty, independently-named session and switches to it.
   * Previous sessions are kept, not overwritten -- this is what replaces
   * the old single-draft `reset()`, which used to wipe your only draft's
   * picks with no way back. Starting fresh no longer costs you anything.
   */
  startNewSession: () => void;
  /**
   * Permanently removes one session. Deleting the active one switches to
   * the next-newest remaining session, or creates a fresh empty one if
   * none remain -- Live Draft always has an active session to show.
   */
  deleteSession: (id: string) => void;
  /** FR2.1: mark any player as drafted by any team -- always allowed regardless of whose turn it is. Applies to the ACTIVE session. */
  markDrafted: (playerId: string, teamSlot: number) => void;
  /** FR2.2: pop the most recent pick from the ACTIVE session. */
  undo: () => void;
  yourTeamSlot: number;
  /** Derived from the active session's `picks` filtered to `teamSlot === yourTeamSlot`, not separately tracked state. */
  yourRoster: string[];
  /** `isDraftComplete` against the active session's own frozen `teamCount`/`rounds` (not necessarily today's live Config -- see `LiveDraftSession`'s doc comment). Still editable via `undo`/a larger `rounds` value, so this is a derived flag, not a one-way latch. */
  complete: boolean;
}

/**
 * React hook wrapping the pure functions above + localStorage persistence,
 * matching `draftConfig.ts`'s `useDraftConfig` pattern -- now over a *list*
 * of sessions instead of one global draft. `config.pickSlot`/`teamCount`/
 * `rounds` seed a fresh session on creation and stay synced to it while it
 * has no picks yet -- once the ACTIVE session has picks, `DraftConfigForm`
 * blocks editing `teamCount`/`pickSlot` entirely (FR2.5), so the sync
 * becomes a no-op by then, same as before sessions existed (just now scoped
 * to whichever session is active, not the one global draft).
 */
export function useLiveDraftSessions(config: DraftConfig): LiveDraftSessionsActions {
  const [data, setData] = useState<LiveDraftSessionsData>(() => getLiveDraftSessions(config));

  // FR2.5: auto-save to localStorage on every change. A plain effect writing
  // to an external system (not a setState-in-effect), so it runs after every
  // render where `data` changed, covering markDrafted/undo/the sync below in
  // one place.
  useEffect(() => {
    setLiveDraftSessions(data);
  }, [data]);

  const activeSession =
    data.sessions.find((s) => s.id === data.activeSessionId) ?? data.sessions[0];

  // Keeps the ACTIVE session's teamCount/rounds/pickSlot synced to the live
  // DraftConfig while it still has zero picks -- compared directly every
  // render (not "did config change since last render"), so this also
  // catches Config being edited on a *different page* (Config and Live
  // Draft are different routes -- this hook fully unmounts while on
  // /config) and this component then mounting fresh. A "did the prop
  // change" comparison initialized from the current config would miss that
  // entirely, since on a fresh mount it trivially matches the current
  // config from the start -- the exact bug this pattern already fixed once
  // for pickSlot alone, before sessions existed. Adjusted during render,
  // not a setState-in-effect.
  if (
    activeSession.state.picks.length === 0 &&
    (activeSession.teamCount !== config.teamCount ||
      activeSession.rounds !== config.rounds ||
      activeSession.state.pickSlot !== config.pickSlot)
  ) {
    const syncedSessionId = activeSession.id;
    setData((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.id === syncedSessionId
          ? {
              ...s,
              teamCount: config.teamCount,
              rounds: config.rounds,
              state: { ...s.state, pickSlot: config.pickSlot },
            }
          : s,
      ),
    }));
  }

  const updateActiveSession = useCallback(
    (updater: (session: LiveDraftSession) => LiveDraftSession) => {
      setData((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) => (s.id === prev.activeSessionId ? updater(s) : s)),
      }));
    },
    [],
  );

  const markDrafted = useCallback(
    (playerId: string, teamSlot: number) => {
      updateActiveSession((session) => ({
        ...session,
        state: addPick(session.state, playerId, teamSlot),
      }));
    },
    [updateActiveSession],
  );

  const undo = useCallback(() => {
    updateActiveSession((session) => ({ ...session, state: undoLastPick(session.state) }));
  }, [updateActiveSession]);

  const switchToSession = useCallback((id: string) => {
    setData((prev) =>
      prev.sessions.some((s) => s.id === id) ? { ...prev, activeSessionId: id } : prev,
    );
  }, []);

  const startNewSession = useCallback(() => {
    setData((prev) => {
      const next = createLiveDraftSession(config);
      return { sessions: [...prev.sessions, next], activeSessionId: next.id };
    });
  }, [config]);

  const deleteSession = useCallback(
    (id: string) => {
      setData((prev) => {
        const remaining = prev.sessions.filter((s) => s.id !== id);
        if (remaining.length === 0) {
          const next = createLiveDraftSession(config);
          return { sessions: [next], activeSessionId: next.id };
        }
        const activeSessionId =
          prev.activeSessionId === id
            ? [...remaining].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0].id
            : prev.activeSessionId;
        return { sessions: remaining, activeSessionId };
      });
    },
    [config],
  );

  const yourTeamSlot = activeSession.state.pickSlot;
  const yourRoster = rosterIdsForTeamSlot(activeSession.state.picks, yourTeamSlot);
  const complete = isDraftComplete(
    activeSession.state.picks,
    activeSession.teamCount,
    activeSession.rounds,
  );

  return {
    sessions: [...data.sessions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    activeSession,
    switchToSession,
    startNewSession,
    deleteSession,
    markDrafted,
    undo,
    yourTeamSlot,
    yourRoster,
    complete,
  };
}
