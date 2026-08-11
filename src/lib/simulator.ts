import { getRecommendations } from "@/components/draft/RecommendationPanel";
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
 * Builds the bot's candidate pool for one pick: `getRecommendations`'s two
 * picks (bestAtNeed first, then bestValue -- the same FR2.4 valuation
 * function Live Draft's "Recommended" panel uses, not a parallel model),
 * then pads with the next-best-available players by `valueScore` until
 * there are up to `MAX_CANDIDATES`, skipping duplicates. `players` is the
 * FULL ranked list (rankings.ts's output), not pre-filtered to available --
 * `getRecommendations` does that filtering itself, and the padding loop
 * below needs the same already-sorted available list it computes.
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
