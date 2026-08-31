import { TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { bucketRoster, noSlackLeft } from "@/components/draft/RosterPanel";
import { pickNumberToRound, pickNumberToTeamSlot } from "@/lib/draftState";
import type { DraftConfig, DraftPick, Player, Position, RecommendationSettings } from "@/lib/types";
import { FLEX_ELIGIBLE_POSITIONS } from "@/lib/types";

/**
 * Real draft strategy waits on DST/K until literally the last picks of the
 * draft, regardless of how good either looks -- rankings.ts deliberately
 * excludes them from VORP entirely (year-over-year defensive/kicking stats
 * aren't predictive enough to compete with skill-position VORP; giving them
 * a real VORP was tried and reverted after it made a stress-tested bot draft
 * a defense in round 2 -- see rankings.ts's STATS_ELIGIBLE_POSITIONS comment
 * and IMPLEMENTATION_PLAN.md). So `bestAtNeed` treats DST/K as a strictly
 * lower tier of need than any skill position, only recommended once every
 * skill-position starting slot is filled AND each is individually eligible
 * (DST: no slack left anywhere in the draft, `noSlackLeft`/RosterPanel.tsx;
 * K: that same rule, or a personal round-number preference that replaces it
 * -- see `getRecommendations`' own doc comment for the full per-position
 * breakdown) -- not just once starting slots are full. Without the
 * bench-capacity check DST originated from, DST/K could get recommended
 * many rounds before the real "final picks" rule, while bench
 * (handcuffs/upside stashes) still had open room -- the actual bug a real
 * draft surfaced in an earlier session.
 */
const LOW_PRIORITY_POSITIONS: readonly Position[] = ["DST", "K"];

/**
 * Positions where the roster still has room in a *starting* slot -- named
 * slots or FLEX, never BENCH (per PRD.md's two-line wireframe: "best value at
 * a position you still need" means a starting-slot need, not a bench spot).
 */
function neededPositions(
  draftedIds: string[],
  players: Player[],
  rosterSlots: DraftConfig["rosterSlots"],
): Set<Position> {
  const buckets = bucketRoster(draftedIds, players, rosterSlots);
  const needed = new Set<Position>();

  for (const bucket of buckets) {
    if (bucket.key === "BENCH" || bucket.filled >= bucket.capacity) continue;
    if (bucket.key === "FLEX") {
      for (const position of FLEX_ELIGIBLE_POSITIONS) needed.add(position);
    } else {
      needed.add(bucket.key);
    }
  }

  return needed;
}

/**
 * Picks the best DST/K once you're actually in the DST/K-drafting window
 * (`noSlackLeft` gate below already handled). `available` is valueScore-
 * sorted, which for DST/K is 100% ADP -- used here only to decide WHICH
 * position (DST vs K) comes first, matching real strategy's "DST before K"
 * convention (already reflected in ADP; see LOW_PRIORITY_POSITIONS' doc
 * comment for why DST/K don't get a real VORP to drive this instead).
 * WITHIN that position, prefers real per-game production over ADP -- ADP's
 * crowd wisdom is specifically unreliable for DST/K (see the same comment),
 * but a real sack/turnover/points-allowed or kicking history is a genuine,
 * if imperfect, signal once you've already decided "it's this position's
 * turn." Falls back to ADP order when nobody in that position has any
 * history yet (e.g. a slate of relocated/renamed DSTs or new kickers).
 */
function bestAtLowPriorityNeed(
  available: Player[],
  lowPriorityNeeded: Set<Position>,
): Player | null {
  const firstEligiblePosition = available.find((p) => lowPriorityNeeded.has(p.position))?.position;
  if (!firstEligiblePosition) return null;

  const withinPosition = available.filter((p) => p.position === firstEligiblePosition);
  return withinPosition.reduce((best, candidate) =>
    (candidate.pointsPerGame ?? -Infinity) > (best.pointsPerGame ?? -Infinity) ? candidate : best,
  );
}

/**
 * Minimum remaining pool at a position before a gap is meaningful to
 * compare against that pool's own mean gap -- a 2-3 player sample makes
 * "this gap is unusually big" statistically meaningless. Below this, only
 * the pool.length <= 1 case (genuinely out of options) counts as a cliff.
 */
const MIN_POOL_FOR_CLIFF_CHECK = 4;
/** How many times larger than the position's own mean consecutive-player gap the top gap must be to count as a cliff. Picked to flag a real standout drop-off, not routine week-to-week ADP noise. */
const CLIFF_GAP_MULTIPLIER = 1.75;
/**
 * How many of the best remaining players at a position the mean gap is
 * computed over -- NOT the whole remaining pool. Real distributions are
 * long-tailed: once you're past the "starter-relevant" players, dozens or
 * hundreds of near-replacement-level players sit within a hair of each
 * other, dragging the mean gap toward ~0 and making almost ANY top-of-pool
 * gap look "unusually large" by comparison. Verified against real data:
 * without this window, every position was flagged as a cliff at the very
 * start of a fresh draft, which is obviously wrong -- confined the
 * comparison to a window that stays meaningful regardless of how deep the
 * full pool goes.
 */
const CLIFF_COMPARISON_WINDOW = 20;

interface CliffInfo {
  isCliff: boolean;
  /** The gap itself (in valueScore units), for weighing against the value cost of chasing it -- see `bestAtSkillNeed`. 0 when `isCliff` is false. */
  cliffGap: number;
}

/**
 * Whether the current best available player at `position` is about to fall
 * off a real depth cliff, and by how much -- deliberately NOT the same
 * thing as `Player.tier` (rankings.ts's tiers are k-means clusters computed
 * across ALL positions together, mixing RBs/WRs/QBs/etc, since that's what
 * makes valueScore cross-position-comparable in the first place -- exactly
 * the wrong shape for "is RB *specifically* about to get worse," which only
 * makes sense scoped to one position). Compares the gap right after the top
 * available player at this position against that position's own typical
 * gap size, within `CLIFF_COMPARISON_WINDOW` -- self-normalizing within
 * that window, so it doesn't need a hand-tuned absolute threshold that
 * would mean something different at RB (dozens of viable players) vs K
 * (never called for DST/K anyway -- see LOW_PRIORITY_POSITIONS).
 *
 * `available` is assumed already sorted best-to-worst by `valueScore`
 * (rankings.ts's output, the same precondition `getRecommendations` already
 * relies on) -- filtering by position preserves that order, so this doesn't
 * re-sort.
 */
function positionCliffInfo(available: Player[], position: Position): CliffInfo {
  const pool = available.filter((p) => p.position === position).slice(0, CLIFF_COMPARISON_WINDOW);
  if (pool.length <= 1) return { isCliff: pool.length === 1, cliffGap: 0 };
  if (pool.length < MIN_POOL_FOR_CLIFF_CHECK) return { isCliff: false, cliffGap: 0 };

  const gaps: number[] = [];
  for (let i = 0; i < pool.length - 1; i++) {
    gaps.push(pool[i].valueScore - pool[i + 1].valueScore);
  }
  const meanGap = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  const isCliff = meanGap > 0 && gaps[0] > meanGap * CLIFF_GAP_MULTIPLIER;
  return { isCliff, cliffGap: isCliff ? gaps[0] : 0 };
}

/** Convenience wrapper for callers (`flagsFor`) that only need the boolean, not the gap size. */
function isPositionCliff(available: Player[], position: Position): boolean {
  return positionCliffInfo(available, position).isCliff;
}

/**
 * `bestAtNeed`'s skill-position candidate, cliff-aware. Identical to the
 * original "first in valueScore order among needed positions" behavior
 * EXCEPT when a currently-needed position is genuinely at a depth cliff
 * (`positionCliffInfo`) AND the cliff itself (in valueScore terms) is
 * bigger than the value you'd be giving up by taking that pick instead of
 * the plain best-available need pick right now.
 *
 * That cost check is required, not optional -- an earlier version treated
 * any cliff flag as an absolute override, and a stress test against real
 * data caught it recommending a real reach: at pick 1, with every position
 * simultaneously "needed" on an empty roster, it would have skipped the
 * #2-overall RB entirely in favor of a much lower-valueScore player just
 * because that player's position (TE/QB) has a well-known cliff -- no real
 * drafter passes on a top-2-overall player for that reason this early, and
 * the fix is to only chase urgency when it's cheap, not treat it as an
 * absolute trump card. This is a second, narrower correction on top of the
 * DST/K VORP reweighting reverted earlier this session -- same lesson
 * (verify against real data before trusting a plausible-sounding heuristic),
 * applied one layer deeper.
 *
 * Among positions that DO clear that cost bar, valueScore still breaks the
 * tie. Runs the same for bots (`simulator.ts`'s `pickCandidates` calls
 * `getRecommendations` with no `turnContext`) since it needs nothing beyond
 * what `bestAtNeed` already receives.
 */
function bestAtSkillNeed(available: Player[], skillNeeded: Set<Position>): Player | null {
  if (skillNeeded.size === 0) return null;
  const plainBest = available.find((p) => skillNeeded.has(p.position)) ?? null;
  if (!plainBest) return null;

  const worthChasing: Player[] = [];
  for (const position of skillNeeded) {
    const { isCliff, cliffGap } = positionCliffInfo(available, position);
    if (!isCliff) continue;
    const candidate = available.find((p) => p.position === position);
    if (!candidate) continue;
    const costOfChasingCliff = plainBest.valueScore - candidate.valueScore;
    if (cliffGap > costOfChasingCliff) worthChasing.push(candidate);
  }

  if (worthChasing.length === 0) return plainBest;
  return worthChasing.reduce((best, candidate) =>
    candidate.valueScore > best.valueScore ? candidate : best,
  );
}

/** The next overall pick number where it's your turn again, strictly after `currentPick`. */
function computeNextPickNumber(
  currentPick: number,
  teamCount: number,
  yourTeamSlot: number,
): number {
  let pick = currentPick + 1;
  while (pickNumberToTeamSlot(pick, teamCount) !== yourTeamSlot) pick++;
  return pick;
}

export interface PlayerFlags {
  /** This player's position is about to fall off a depth cliff -- see `isPositionCliff`. */
  isPositionCliff: boolean;
  /** This player's ADP is earlier than your next turn -- someone else will likely take them first if you pass now. */
  wontSurviveToNextPick: boolean;
}

const NO_FLAGS: PlayerFlags = { isPositionCliff: false, wontSurviveToNextPick: false };

function flagsFor(
  player: Player | null,
  available: Player[],
  nextPickNumber: number | null,
): PlayerFlags {
  if (!player) return NO_FLAGS;
  return {
    isPositionCliff: isPositionCliff(available, player.position),
    wontSurviveToNextPick:
      nextPickNumber !== null && player.adpValue !== null && player.adpValue < nextPickNumber,
  };
}

/** Last N picks scanned for a run -- large enough to catch a real trend, small enough that a run from 3 rounds ago doesn't still count as "current." */
const RUN_WINDOW_SIZE = 6;
/** Minimum picks at one position within the window before it's a "run," not just routine variance. */
const RUN_MIN_COUNT = 3;

export interface PositionalRun {
  position: Position;
  count: number;
  window: number;
}

/**
 * Flags a position getting drafted unusually fast right now -- e.g. "4 of
 * the last 6 picks were RBs." Draft-dynamics context, not a specific
 * player recommendation, so it's surfaced as its own line rather than
 * folded into `bestValue`/`bestAtNeed`.
 */
function detectPositionalRun(
  picks: DraftPick[],
  playerById: Map<string, Player>,
): PositionalRun | null {
  const recent = picks.slice(-RUN_WINDOW_SIZE);
  if (recent.length < RUN_MIN_COUNT) return null;

  const counts = new Map<Position, number>();
  for (const pick of recent) {
    const player = playerById.get(pick.playerId);
    if (!player) continue;
    counts.set(player.position, (counts.get(player.position) ?? 0) + 1);
  }

  let topPosition: Position | null = null;
  let topCount = 0;
  for (const [position, count] of counts) {
    if (count > topCount) {
      topPosition = position;
      topCount = count;
    }
  }

  return topPosition && topCount >= RUN_MIN_COUNT
    ? { position: topPosition, count: topCount, window: recent.length }
    : null;
}

/** Everything `getRecommendations` needs to compute the turn-timing signals (`wontSurviveToNextPick`, `positionalRun`) -- optional, since bots (`simulator.ts`) call `getRecommendations` with none of this and don't need it. */
export interface TurnContext {
  picks: DraftPick[];
  currentPick: number;
  yourTeamSlot: number;
}

export interface Recommendations {
  bestValue: Player | null;
  bestValueFlags: PlayerFlags;
  bestAtNeed: Player | null;
  bestAtNeedFlags: PlayerFlags;
  /** Null when no position is currently being drafted unusually fast. */
  positionalRun: PositionalRun | null;
}

/**
 * FR2.4's single valuation function -- Phase 3's AI opponents call this
 * directly (FR3.1), not a parallel implementation. `players` is assumed
 * already ranked/sorted best-to-worst by `valueScore` (rankings.ts's output),
 * so "best" is just "first in list order" once undrafted/needed filters
 * apply.
 *
 * - `bestValue`: the single highest-`valueScore` player nobody has drafted
 *   (and not `preferences`-excluded -- see below).
 * - `bestAtNeed`: for a skill-position need, the highest-`valueScore`
 *   undrafted player at a position where `yourRosterIds`' roster still has
 *   an open starting slot (not counting bench) -- cliff-aware, see
 *   `bestAtSkillNeed`. DST/K take priority only once eligible (see
 *   LOW_PRIORITY_POSITIONS/`noSlackLeft` and `preferences` below) and, once
 *   eligible, are chosen by real per-game production within whichever
 *   position ADP ranks first -- not by `valueScore` -- see
 *   `bestAtLowPriorityNeed`'s doc comment for why.
 * - `bestValueFlags`/`bestAtNeedFlags`: per-player context ("Cliff," "Won't
 *   last") -- `wontSurviveToNextPick` only populates when `turnContext` is
 *   given, since it needs to know when your next turn actually comes around.
 * - `positionalRun`: draft-dynamics context independent of either
 *   recommended player, also `turnContext`-only.
 *
 * `preferences` (optional) is what makes this function's output personal to
 * ONE drafter rather than an objective valuation -- omitted entirely by
 * `simulator.ts`'s bot call site (bots represent other real drafters, who
 * don't share your personal preferences; see `DraftConfig.
 * recommendationSettings`'s doc comment), passed by both of your own
 * "Recommended" panels (Live Draft, Mock Draft's your-turn view):
 * - `excludeQB`/`excludeDST`: the excluded position never appears as
 *   `bestValue` OR `bestAtNeed` -- enforced once, by filtering `available`
 *   itself, so every downstream computation (cliff checks included)
 *   naturally never considers it, rather than re-checking the exclusion in
 *   several separate places.
 * - `kickerMinRound`: replaces (does not stack with) `noSlackLeft` as K's
 *   own eligibility gate for `bestAtNeed` -- a kicker becomes eligible once
 *   the current round is >= this, full stop, regardless of bench state.
 *   DST keeps the unchanged `noSlackLeft` gate. Needs `turnContext` to know
 *   the current round; with `preferences` given but no `turnContext` (e.g.
 *   Mock Draft's setup screen, before a run exists), K simply isn't
 *   eligible yet -- there's no board to recommend it on at that point
 *   anyway.
 */
export function getRecommendations(
  players: Player[],
  draftedIds: string[] | ReadonlySet<string>,
  yourRosterIds: string[],
  config: DraftConfig,
  turnContext?: TurnContext,
  preferences?: RecommendationSettings,
): Recommendations {
  const draftedSet = draftedIds instanceof Set ? draftedIds : new Set(draftedIds);
  const excludedPositions = new Set<Position>();
  if (preferences?.excludeQB) excludedPositions.add("QB");
  if (preferences?.excludeDST) excludedPositions.add("DST");

  const available = players.filter((p) => !draftedSet.has(p.id) && !excludedPositions.has(p.position));
  const bestValue = available[0] ?? null;

  const needed = neededPositions(yourRosterIds, players, config.rosterSlots);
  const skillNeeded = new Set(
    [...needed].filter((position) => !LOW_PRIORITY_POSITIONS.includes(position)),
  );
  const lowPriorityNeeded = new Set(
    [...needed].filter((position) => LOW_PRIORITY_POSITIONS.includes(position)),
  );

  const draftOutOfSlack = noSlackLeft(yourRosterIds, players, config.rosterSlots, config.rounds);
  const currentRound = turnContext
    ? pickNumberToRound(turnContext.currentPick, config.teamCount)
    : null;
  // DST's eligibility is always the existing bench-capacity rule. K's is
  // that SAME rule when no preferences were given (bots, unaffected) but a
  // pure round-only gate once a human's preferences ARE given -- see this
  // function's doc comment.
  const dstEligible = draftOutOfSlack;
  const kickerEligible = preferences
    ? currentRound !== null && currentRound >= preferences.kickerMinRound
    : draftOutOfSlack;
  const eligibleLowPriorityPositions = new Set(
    [...lowPriorityNeeded].filter((position) => (position === "K" ? kickerEligible : dstEligible)),
  );

  const bestAtNeed =
    bestAtSkillNeed(available, skillNeeded) ??
    (eligibleLowPriorityPositions.size > 0
      ? bestAtLowPriorityNeed(available, eligibleLowPriorityPositions)
      : null) ??
    null;

  const nextPickNumber = turnContext
    ? computeNextPickNumber(turnContext.currentPick, config.teamCount, turnContext.yourTeamSlot)
    : null;
  const positionalRun = turnContext
    ? detectPositionalRun(turnContext.picks, new Map(players.map((p) => [p.id, p])))
    : null;

  return {
    bestValue,
    bestValueFlags: flagsFor(bestValue, available, nextPickNumber),
    bestAtNeed,
    bestAtNeedFlags: flagsFor(bestAtNeed, available, nextPickNumber),
    positionalRun,
  };
}

function RecommendationLine({
  label,
  player,
  flags = NO_FLAGS,
  onSelect,
  disabled = false,
}: {
  label: string;
  player: Player | null;
  /** "Cliff" / "Won't last" badges -- see `PlayerFlags`. Both can show at once; deliberately terse (single words) for a fast phone-glance read, not a sentence explaining each one. */
  flags?: PlayerFlags;
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in a stateless context (e.g. LibraryView's gallery). */
  onSelect?: (player: Player) => void;
  /** No roster room left for `player.position` (see RosterPanel's `blockedPositions`) -- the button stays visible but can't be used, same as a disabled PlayerRow. */
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between header-gap">
      <div className="space-y-0.5">
        <p className="text-label-sm leading-label-sm tracking-label-sm text-muted-foreground">
          {label}
        </p>
        <p className="flex flex-wrap items-center inline-gap text-body-sm leading-body-sm">
          <span>{player ? `${player.name} -- ${player.position} ${player.team}` : "--"}</span>
          {flags.isPositionCliff && (
            <Badge
              variant="outline"
              className="shrink-0 border-primary text-primary"
              tooltip="Value at this position drops sharply after this player -- the next-best option here is a real step down."
            >
              Cliff
            </Badge>
          )}
          {flags.wontSurviveToNextPick && (
            <Badge
              variant="destructive"
              className="shrink-0"
              tooltip="Likely to be drafted by another team before your next pick comes around."
            >
              Won't last
            </Badge>
          )}
        </p>
      </div>
      {onSelect && player && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onSelect(player)}
          disabled={disabled}
        >
          {disabled ? "Roster full" : "Pick"}
        </Button>
      )}
    </div>
  );
}

/**
 * "Best value available" and "best value at a position you still need"
 * (FR2.4), per PRD.md's two-line wireframe -- still the baseline shape, now
 * with optional context layered on top rather than more permanent lines:
 * per-player "Cliff"/"Won't last" badges, and a positional-run alert that
 * only renders when one's actually happening. Deliberately terse (phone,
 * seconds between picks, per the recommendation-engine review this session)
 * -- the panel looks exactly as compact as before when nothing unusual is
 * going on, and only grows when there's something genuinely actionable to
 * flag.
 *
 * `recommendations` is computed once by the caller (via `getRecommendations`
 * above) rather than internally here, so Live Draft can reuse the exact same
 * computed object for both these two lines and PlayerBoard's row-highlighting
 * -- one computation, not two independently-run calls that could drift.
 */
export function RecommendationPanel({
  recommendations,
  onSelect,
  blockedPositions,
}: {
  recommendations: Recommendations;
  /** Lets each line's "Pick" button mark that player as drafted directly, without finding them in the table. */
  onSelect?: (player: Player) => void;
  /** Positions with no roster room left for the relevant team (see RosterPanel's `blockedPositions`). A recommended player can still land here -- `bestValue` in particular is position-blind. */
  blockedPositions?: Set<Position>;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recommended</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <RecommendationLine
          label="Best value"
          player={recommendations.bestValue}
          flags={recommendations.bestValueFlags}
          onSelect={onSelect}
          disabled={
            !!recommendations.bestValue &&
            (blockedPositions?.has(recommendations.bestValue.position) ?? false)
          }
        />
        <RecommendationLine
          label="Best at need"
          player={recommendations.bestAtNeed}
          flags={recommendations.bestAtNeedFlags}
          onSelect={onSelect}
          disabled={
            !!recommendations.bestAtNeed &&
            (blockedPositions?.has(recommendations.bestAtNeed.position) ?? false)
          }
        />
        {recommendations.positionalRun && (
          <p className="flex items-center inline-gap text-body-sm leading-body-sm text-destructive">
            <TriangleAlert className="size-4 shrink-0" />
            {recommendations.positionalRun.count} of the last {recommendations.positionalRun.window}{" "}
            picks were {recommendations.positionalRun.position} -- run in progress
          </p>
        )}
      </CardContent>
    </Card>
  );
}
