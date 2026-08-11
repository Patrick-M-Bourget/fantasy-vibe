import type { PlayerSeasonStats, ScoringType } from "@/lib/types";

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

/** Recency weight applied to the more recent of two seasons; the older season gets the remainder. */
const RECENT_SEASON_WEIGHT = 0.7;
const OLDER_SEASON_WEIGHT = 1 - RECENT_SEASON_WEIGHT;

/**
 * Recency-weighted points-per-game across a player's 1-2 most recent seasons.
 * Null for an empty `seasonStats` array (rookies, and all DST/K in v1) --
 * ranking falls back to ADP alone for those, handled in rankings.ts.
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

  const perSeasonPpg = seasonStats.map(
    (season) => calculateSeasonPoints(season, scoringType) / season.gamesPlayed,
  );

  if (perSeasonPpg.length === 1) {
    return perSeasonPpg[0];
  }

  const [mostRecent, older] = perSeasonPpg;
  return mostRecent * RECENT_SEASON_WEIGHT + older * OLDER_SEASON_WEIGHT;
}
