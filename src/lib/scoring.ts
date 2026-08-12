import type { DstSeasonStats, KickerSeasonStats, PlayerSeasonStats, ScoringType } from "@/lib/types";

/** Points awarded per reception, by scoring format -- the entire format difference. */
const RECEPTION_POINTS: Record<ScoringType, number> = {
  standard: 0,
  "half-ppr": 0.5,
  ppr: 1,
};

/**
 * Fantasy points for one season of raw stats under a given scoring format.
 * Standard formulas: 1pt/25 pass yds, 4pt/pass TD, -2pt/INT, 1pt/10 rush yds,
 * 6pt/rush TD, 1pt/10 rec yds, 6pt/rec TD, reception points per `scoringType`,
 * -2pt/fumble lost.
 */
export function calculateSeasonPoints(stats: PlayerSeasonStats, scoringType: ScoringType): number {
  const passingPoints = stats.passYards / 25 + stats.passTds * 4 + stats.interceptions * -2;
  const rushingPoints = stats.rushYards / 10 + stats.rushTds * 6;
  const receivingPoints =
    stats.recYards / 10 + stats.recTds * 6 + stats.receptions * RECEPTION_POINTS[scoringType];
  const fumblePoints = stats.fumblesLost * -2;

  return passingPoints + rushingPoints + receivingPoints + fumblePoints;
}

/**
 * Points-allowed-per-game tier values, standard across most platforms
 * (ESPN/Yahoo/Sleeper defaults agree on this exact bracket structure).
 * Doesn't vary by `ScoringType` -- reception-point format only affects
 * offensive skill positions, never DST/K.
 */
const POINTS_ALLOWED_TIER_VALUES = {
  shutout: 10,
  oneToSix: 7,
  sevenToThirteen: 4,
  fourteenToTwenty: 1,
  twentyOneToTwentySeven: 0,
  twentyEightToThirtyFour: -1,
  thirtyFivePlus: -4,
} as const satisfies Record<keyof DstSeasonStats["pointsAllowedByTier"], number>;

/**
 * Fantasy points for one season of team-defense stats. Standard formula:
 * 1pt/sack, 2pt/interception, 2pt/fumble recovery, 2pt/safety, 6pt/defensive
 * or special-teams TD, plus the points-allowed tier bracket the team landed
 * in each game that season (summed from the histogram, not the season's
 * total points allowed -- the tiers are inherently per-game, not linear, so
 * they can't be computed from a season total the way yardage/TD stats can).
 */
export function calculateDstSeasonPoints(stats: DstSeasonStats): number {
  const turnoverPoints = stats.sacks * 1 + stats.interceptions * 2 + stats.fumbleRecoveries * 2;
  const touchdownPoints = (stats.defensiveTds + stats.specialTeamsTds) * 6;
  const safetyPoints = stats.safeties * 2;
  const pointsAllowedPoints = (
    Object.keys(POINTS_ALLOWED_TIER_VALUES) as (keyof typeof POINTS_ALLOWED_TIER_VALUES)[]
  ).reduce(
    (sum, tier) => sum + stats.pointsAllowedByTier[tier] * POINTS_ALLOWED_TIER_VALUES[tier],
    0,
  );

  return turnoverPoints + touchdownPoints + safetyPoints + pointsAllowedPoints;
}

/**
 * Fantasy points for one season of kicking stats. Standard distance-tiered
 * formula: 1pt/PAT, 3pt/FG under 40 yards, 4pt/FG 40-49, 5pt/FG 50+. No
 * missed-FG penalty -- platforms disagree on this (some apply -1, some
 * don't), and there's no single "standard" to match, so this deliberately
 * doesn't penalize misses rather than guessing at a rule that may not match
 * a given league.
 */
export function calculateKickerSeasonPoints(stats: KickerSeasonStats): number {
  return (
    stats.patMade * 1 + stats.fgMade0to39 * 3 + stats.fgMade40to49 * 4 + stats.fgMade50Plus * 5
  );
}

/** Recency weight applied to the more recent of two seasons; the older season gets the remainder. */
const RECENT_SEASON_WEIGHT = 0.7;
const OLDER_SEASON_WEIGHT = 1 - RECENT_SEASON_WEIGHT;

/**
 * Recency-weighted average across 1-2 most-recent-season-first per-game
 * values -- shared by all three positions' `*PointsPerGame` functions below
 * so the 0.7/0.3 blend exists in exactly one place, not three.
 */
function recencyWeightedAverage(perSeasonPpg: number[]): number {
  if (perSeasonPpg.length === 1) {
    return perSeasonPpg[0];
  }
  const [mostRecent, older] = perSeasonPpg;
  return mostRecent * RECENT_SEASON_WEIGHT + older * OLDER_SEASON_WEIGHT;
}

/**
 * Recency-weighted points-per-game across a player's 1-2 most recent
 * seasons. Null for an empty `seasonStats` array (rookies) -- ranking falls
 * back to ADP alone for those, handled in rankings.ts.
 *
 * `seasonStats` is assumed ordered most-recent-first, matching
 * `StaticPlayerRecord`'s doc comment ("most recent 1-2 seasons").
 */
export function calculatePointsPerGame(
  seasonStats: PlayerSeasonStats[],
  scoringType: ScoringType,
): number | null {
  if (seasonStats.length === 0) {
    return null;
  }
  return recencyWeightedAverage(
    seasonStats.map((season) => calculateSeasonPoints(season, scoringType) / season.gamesPlayed),
  );
}

/** Same recency-weighted-PPG shape as `calculatePointsPerGame`, for team defenses. Null when there's no history yet (e.g. a relocated/renamed franchise). */
export function calculateDstPointsPerGame(seasonStats: DstSeasonStats[]): number | null {
  if (seasonStats.length === 0) {
    return null;
  }
  return recencyWeightedAverage(
    seasonStats.map((season) => calculateDstSeasonPoints(season) / season.gamesPlayed),
  );
}

/** Same recency-weighted-PPG shape as `calculatePointsPerGame`, for kickers. Null for a kicker with no games in the lookback window (e.g. a rookie or one who just changed teams). */
export function calculateKickerPointsPerGame(seasonStats: KickerSeasonStats[]): number | null {
  if (seasonStats.length === 0) {
    return null;
  }
  return recencyWeightedAverage(
    seasonStats.map((season) => calculateKickerSeasonPoints(season) / season.gamesPlayed),
  );
}
