import { useCallback, useState } from "react";

/**
 * Per-player free-text notes, keyed by Sleeper `player_id` -- the same join
 * key used everywhere else in this app. Deliberately NOT part of `Player`/
 * `StaticPlayerRecord` (rankings.ts's output/input): a note is pure user
 * annotation, unrelated to ranking, and needs to stay identical across Cheat
 * Sheet, Live Draft, and Mock Draft -- one shared `Record<playerId, note>`
 * map, not three independent copies (same reasoning as `DraftConfig`, not
 * `DraftState`, which IS deliberately split per mode).
 *
 * Deliberately NOT draft-scoped: resetting or completing a live/mock draft
 * (`liveDraftState`/`mockDraftState`) never touches this key, since a note
 * is about the real player, not about one specific draft run -- annotate a
 * player once, see it in every mode and every future mock run.
 */
const PLAYER_NOTES_KEY = "playerNotes";

function readPlayerNotes(): Record<string, string> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(PLAYER_NOTES_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const notes: Record<string, string> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      // Empty strings are dropped, not just tolerated -- setNote never
      // writes one (see below), so one showing up here means external/
      // malformed data; treating it as "no note" keeps both paths agreeing
      // on what "has a note" means.
      if (typeof value === "string" && value !== "") notes[id] = value;
    }
    return notes;
  } catch {
    return {};
  }
}

function writePlayerNotes(notes: Record<string, string>): void {
  try {
    localStorage.setItem(PLAYER_NOTES_KEY, JSON.stringify(notes));
  } catch {
    // localStorage unavailable/full -- degrade to in-memory-only for this
    // session, same as draftConfig.ts/draftState.ts.
  }
}

export interface PlayerNotesActions {
  notes: Record<string, string>;
  /** Trims the input; an empty result clears the note entirely (removed from storage, never persisted as ""). */
  setNote: (playerId: string, note: string) => void;
}

/**
 * React hook wrapping the pure functions above + localStorage persistence,
 * matching `draftConfig.ts`'s `useDraftConfig` pattern. Called independently
 * by each of Cheat Sheet, Live Draft, and Mock Draft (same as those pages
 * each call `buildRankings`/`getSleeperPlayerCache` independently) rather
 * than lifted into one shared ancestor -- there's no shared ancestor across
 * all three routes to lift it into, and localStorage is itself the single
 * source of truth, so three independent hook instances reading/writing the
 * same key stay consistent without needing to be the same React state.
 */
export function usePlayerNotes(): PlayerNotesActions {
  const [notes, setNotes] = useState<Record<string, string>>(() => readPlayerNotes());

  const setNote = useCallback((playerId: string, note: string) => {
    const trimmed = note.trim();
    setNotes((prev) => {
      if ((prev[playerId] ?? "") === trimmed) return prev; // no-op edit -- e.g. blurring without changing anything
      const next = { ...prev };
      if (trimmed === "") {
        delete next[playerId];
      } else {
        next[playerId] = trimmed;
      }
      writePlayerNotes(next);
      return next;
    });
  }, []);

  return { notes, setNote };
}
