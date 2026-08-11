import { getRecommendations } from "@/components/draft/RecommendationPanel";
import { bucketRoster } from "@/components/draft/RosterPanel";
import { totalRosterSize } from "@/lib/mockDraftState";
import type { DraftConfig, Player } from "@/lib/types";

/** Returns a float in [0, 1) -- injectable so bot behavior is deterministic and testable, defaults to `Math.random` for real runs. */
export type RandomFn = () => number;

/**
 * Weighted-random pick, not "always take the top-ranked candidate" --
 * FR3.1's "randomness injected on top of the ranking" is what makes bot
 * picks feel like a real, slightly-unpredictable league instead of every
 * simulated draft producing the exact same result at a given pick slot.
 * Index 0 (bestAtNeed) outweighs index 1 (bestValue) 4:3 -- a mild bias
 * toward addressing roster need over pure value, same as most real
 * drafters, without making it a hard rule.
 */
const CANDIDATE_WEIGHTS = [0.4, 0.3, 0.2, 0.1] as const;
const MAX_CANDIDATES = CANDIDATE_WEIGHTS.length;

/**
 * Every non-BENCH roster slot (named positions + FLEX) still open for this
 * bot -- i.e. how many of its remaining picks are genuinely spoken for by
 * roster construction, not free to spend on a redundant/luxury player.
 * Reuses `bucketRoster` (RosterPanel) rather than re-deriving the same
 * greedy fill logic `RecommendationPanel`'s `neededPositions` already does.
 */
function openRequiredSlots(botRosterIds: string[], players: Player[], config: DraftConfig): number {
  return bucketRoster(botRosterIds, players, config.rosterSlots).reduce(
    (sum, bucket) =>
      bucket.key === "BENCH" ? sum : sum + Math.max(bucket.capacity - bucket.filled, 0),
    0,
  );
}

/**
 * Builds the bot's candidate pool for one pick: `getRecommendations`'s two
 * picks (bestAtNeed first, then bestValue -- the same FR2.4 valuation
 * function Live Draft's "Recommended" panel uses, not a parallel model),
 * then pads with the next-best-available players by `valueScore` until
 * there are up to `MAX_CANDIDATES`, skipping duplicates. `players` is the
 * FULL ranked list (rankings.ts's output), not pre-filtered to available --
 * `getRecommendations` does that filtering itself, and the padding loop
 * below needs the same already-sorted available list it computes.
 *
 * Exception: once this bot has no picks left to spare -- the number of
 * picks it still gets (its full roster size minus what it's drafted so far)
 * has dropped to (or below) the number of required named/FLEX slots still
 * open -- every remaining candidate MUST come from `bestAtNeed`, full stop.
 * Without this, `bestValue`/the padding candidates are always position-blind
 * (there are hundreds of undrafted skill players at any point in a ~800-
 * player pool, so they're essentially never a DST/K), and the 60% combined
 * weight on those three non-`bestAtNeed` slots meant a bot could -- and in
 * real runs, reliably did -- coast through its final bench rounds on
 * redundant skill players and finish the draft with an empty DST or K
 * slot, or 5+ of one skill position, with no rounds left to correct it.
 * Real drafters don't gamble away their last kicker/DST slot; this makes
 * that a hard rule only in the exact situation where there's no slack left
 * to gamble with, leaving the normal weighted-random "mild bias" behavior
 * untouched everywhere else.
 */
export function pickCandidates(
  players: Player[],
  draftedIds: string[] | ReadonlySet<string>,
  botRosterIds: string[],
  config: DraftConfig,
): Player[] {
  const draftedSet = draftedIds instanceof Set ? draftedIds : new Set(draftedIds);
  const available = players.filter((p) => !draftedSet.has(p.id));
  const { bestValue, bestAtNeed } = getRecommendations(players, draftedSet, botRosterIds, config);

  const picksRemaining = totalRosterSize(config.rosterSlots) - botRosterIds.length;
  const requiredSlotsOpen = openRequiredSlots(botRosterIds, players, config);
  if (bestAtNeed && picksRemaining <= requiredSlotsOpen) {
    return [bestAtNeed];
  }

  const candidates: Player[] = [];
  const seen = new Set<string>();
  const tryAdd = (player: Player | null) => {
    if (player && !seen.has(player.id) && candidates.length < MAX_CANDIDATES) {
      seen.add(player.id);
      candidates.push(player);
    }
  };

  tryAdd(bestAtNeed);
  tryAdd(bestValue);
  for (const player of available) {
    if (candidates.length >= MAX_CANDIDATES) break;
    tryAdd(player);
  }

  return candidates;
}

/**
 * Weighted-random selection from a candidate list. Weights are sliced to
 * however many candidates actually exist and re-normalized (dividing by
 * their sum) so a short list (e.g. only 2 players left in the whole player
 * pool) still sums to a valid probability distribution instead of always
 * picking index 0 (which dividing-by-an-un-renormalized-partial-sum would
 * silently do).
 */
export function chooseBotPick(candidates: Player[], random: RandomFn = Math.random): Player {
  if (candidates.length === 0) {
    throw new Error("chooseBotPick: candidates must not be empty");
  }

  const weights = CANDIDATE_WEIGHTS.slice(0, candidates.length);
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);
  let roll = random() * totalWeight;

  for (let i = 0; i < candidates.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return candidates[i];
  }
  return candidates[candidates.length - 1]; // floating-point fallback -- roll should always cross 0 before here
}

/**
 * FR3.1: one bot's pick for the current turn. `null` only if there are
 * literally no undrafted players left in the entire pool (shouldn't happen
 * given `isMockDraftComplete` ends the draft before rosters could outrun the
 * player pool, but guarded rather than assumed).
 */
export function simulateBotPick(
  players: Player[],
  draftedIds: string[] | ReadonlySet<string>,
  botRosterIds: string[],
  config: DraftConfig,
  random: RandomFn = Math.random,
): Player | null {
  const candidates = pickCandidates(players, draftedIds, botRosterIds, config);
  if (candidates.length === 0) return null;
  return chooseBotPick(candidates, random);
}
