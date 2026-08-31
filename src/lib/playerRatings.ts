import { useCallback, useState } from "react";

/**
 * Per-player 1-4 star ratings, keyed by Sleeper `player_id` -- the same join
 * key used everywhere else in this app. Deliberately NOT part of `Player`/
 * `StaticPlayerRecord` (rankings.ts's output/input): a rating is pure user
 * annotation, unrelated to ranking (never fed into `valueScore`/VORP/tier,
 * same as NOTES -- see `playerNotes.ts`'s doc comment for the reasoning this
 * mirrors), and needs to stay identical across Cheat Sheet, Live Draft, and
 * Mock Draft -- one shared `Record<playerId, rating>` map, not three
 * independent copies.
 *
 * Deliberately NOT draft-scoped: resetting or completing a live/mock draft
 * never touches this key, since a rating is about the real player, not
 * about one specific draft run.
 */
const PLAYER_RATINGS_KEY = "playerRatings";

function isValidRating(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 4;
}

function readPlayerRatings(): Record<string, number> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(PLAYER_RATINGS_KEY);
  } catch {
    return {};
  }
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const ratings: Record<string, number> = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      // A 0/out-of-range/non-integer value here means external/malformed
      // data -- setRating never writes one (0 clears the entry entirely,
      // see below), so dropping it keeps both paths agreeing on what "has
      // a rating" means.
      if (isValidRating(value)) ratings[id] = value;
    }
    return ratings;
  } catch {
    return {};
  }
}

function writePlayerRatings(ratings: Record<string, number>): void {
  try {
    localStorage.setItem(PLAYER_RATINGS_KEY, JSON.stringify(ratings));
  } catch {
    // localStorage unavailable/full -- degrade to in-memory-only for this
    // session, same as draftConfig.ts/draftState.ts/playerNotes.ts.
  }
}

export interface PlayerRatingsActions {
  ratings: Record<string, number>;
  /** 1-4 sets the rating; 0 (or anything outside 1-4) clears it entirely -- never persisted as 0, matching `setNote`'s "empty clears" convention. */
  setRating: (playerId: string, rating: number) => void;
}

/**
 * React hook wrapping the pure functions above + localStorage persistence --
 * exactly `playerNotes.ts`'s `usePlayerNotes` pattern, one field type over
 * (a 1-4 int instead of freeform text). Called independently by each of
 * Cheat Sheet, Live Draft, and Mock Draft rather than lifted into one shared
 * ancestor, same reasoning as `usePlayerNotes`.
 */
export function usePlayerRatings(): PlayerRatingsActions {
  const [ratings, setRatings] = useState<Record<string, number>>(() => readPlayerRatings());

  const setRating = useCallback((playerId: string, rating: number) => {
    setRatings((prev) => {
      const next = { ...prev };
      if (isValidRating(rating)) {
        if (prev[playerId] === rating) return prev; // no-op
        next[playerId] = rating;
      } else {
        if (!(playerId in prev)) return prev; // no-op -- already unrated
        delete next[playerId];
      }
      writePlayerRatings(next);
      return next;
    });
  }, []);

  return { ratings, setRating };
}
