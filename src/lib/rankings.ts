import {
  calculateDstPointsPerGame,
  calculateKickerPointsPerGame,
  calculatePointsPerGame,
} from "@/lib/scoring";
import type {
  DraftConfig,
  Player,
  Position,
  ScoringType,
  SleeperPlayerStatus,
  StaticPlayerRecord,
  SupportedTeamCount,
} from "@/lib/types";

/**
 * Positions VORP gets computed for -- QB/RB/WR/TE only. DST/K deliberately
 * excluded: giving them a real VORP on equal footing with skill positions
 * was tried and reverted (see IMPLEMENTATION_PLAN.md) -- year-over-year
 * defensive/kicking stats are far less predictive than skill-position stats
 * (a real, well-documented fantasy-analytics fact, not a data-quality
 * artifact), so blending them 50/50 with ADP the way skill positions do
 * made bots draft a defense as early as round 2 in a stress test -- treating
 * "had a good season last year" as strongly predictive when it barely is.
 * `Player.pointsPerGame` is still computed for DST/K (via
 * `computePointsPerGame` below) for `RecommendationPanel`'s within-position
 * tie-break -- only cross-position VORP/valueScore/tiering stays ADP-only
 * for them, matching real draft-strategy consensus.
 */
const STATS_ELIGIBLE_POSITIONS: readonly Position[] = ["QB", "RB", "WR", "TE"];

/**
 * Dispatches to the right position's points-per-game formula -- computed for
 * every position (including DST/K, despite them being excluded from VORP
 * above) since `Player.pointsPerGame` itself is a general field other
 * consumers read directly (`RecommendationPanel`'s DST/K tie-break, the
 * player board's PPG column). Falls back to null (same as an empty
 * `seasonStats` array) for a rookie, a relocated/renamed DST with no
 * history, or a kicker who just changed teams -- `buildRankings` already has
 * a null-pointsPerGame fallback path (ADP alone) that every position shares.
 */
function computePointsPerGame(record: StaticPlayerRecord, scoringType: ScoringType): number | null {
  switch (record.position) {
    case "DST":
      return calculateDstPointsPerGame(record.dstSeasonStats);
    case "K":
      return calculateKickerPointsPerGame(record.kickerSeasonStats);
    default:
      return calculatePointsPerGame(record.seasonStats, scoringType);
  }
}

/** FFC only publishes ADP for these team counts (verified live) -- see types.ts. */
const SUPPORTED_TEAM_COUNTS: readonly SupportedTeamCount[] = [8, 10, 12, 14];

/** Snaps an 8-14 DraftConfig.teamCount to the nearest bucket FFC actually has ADP for. */
export function snapToSupportedTeamCount(teamCount: number): SupportedTeamCount {
  return SUPPORTED_TEAM_COUNTS.reduce((closest, candidate) =>
    Math.abs(candidate - teamCount) < Math.abs(closest - teamCount) ? candidate : closest,
  );
}

/** Cap on tier count, matching DESIGN.md's 6-color tier-badge ramp. */
const MAX_TIERS = 6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

interface PpgEntry {
  record: StaticPlayerRecord;
  pointsPerGame: number | null;
}

/**
 * Position-specific replacement-level baselines (in points-per-game),
 * derived from roster construction x team count. FLEX is split evenly
 * between RB and WR only -- QB and TE get no flex share. DST/K have no
 * baseline at all -- they're excluded from VORP entirely, see
 * STATS_ELIGIBLE_POSITIONS's doc comment above.
 */
function computeReplacementValues(
  ppgEntries: PpgEntry[],
  config: DraftConfig,
): Partial<Record<Position, number>> {
  const flexShare = config.rosterSlots.FLEX / 2;
  const replacementCounts: Record<"QB" | "RB" | "WR" | "TE", number> = {
    QB: config.teamCount * config.rosterSlots.QB,
    RB: config.teamCount * (config.rosterSlots.RB + flexShare),
    WR: config.teamCount * (config.rosterSlots.WR + flexShare),
    TE: config.teamCount * config.rosterSlots.TE,
  };

  const replacementValues: Partial<Record<Position, number>> = {};

  for (const position of STATS_ELIGIBLE_POSITIONS) {
    const pool = ppgEntries
      .filter((entry) => entry.record.position === position && entry.pointsPerGame !== null)
      .sort((a, b) => (b.pointsPerGame as number) - (a.pointsPerGame as number));

    if (pool.length === 0) continue;

    const replacementCount = replacementCounts[position as "QB" | "RB" | "WR" | "TE"];
    const replacementIndex = clamp(Math.round(replacementCount) - 1, 0, pool.length - 1);
    replacementValues[position] = pool[replacementIndex].pointsPerGame as number;
  }

  return replacementValues;
}

/**
 * Reads each player's ADP value (not yet ranked) for `scoringType`, from the
 * team-count bucket nearest `config.teamCount` -- ADP genuinely varies by
 * league size, so a 10-team draft reads 10-team ADP, not a fixed baseline
 * (see SupportedTeamCount in types.ts).
 */
function computeAdpValues(records: StaticPlayerRecord[], config: DraftConfig): Map<string, number> {
  const teamCountBucket = snapToSupportedTeamCount(config.teamCount);
  const adpById = new Map<string, number>();
  for (const record of records) {
    const value = record.adp[teamCountBucket][config.scoringType];
    if (value !== null) adpById.set(record.id, value);
  }
  return adpById;
}

/** Ranks (1 = best) players ascending by ADP value -- for display (Player.adpRank) only. */
function computeAdpRanks(adpById: Map<string, number>): Map<string, number> {
  const ranked = [...adpById.entries()].sort((a, b) => a[1] - b[1]);
  const adpRankById = new Map<string, number>();
  ranked.forEach(([id], index) => adpRankById.set(id, index + 1));
  return adpRankById;
}

/**
 * Standardizes a set of values to z-scores (mean 0, stddev 1) -- population
 * stddev, since we have the full population of eligible players, not a
 * sample. A zero-variance population (e.g. a single-player pool) maps every
 * value to 0 -- no relative differentiation is possible or meaningful there.
 *
 * This exists because VORP (points) and ADP (draft-slot number, inverted --
 * lower is better) are different units on different scales. Blending them by
 * RANK POSITION instead of by standardized value was the bug found testing
 * this against real data: rank positions are always exactly 1 apart by
 * construction, so every consecutive gap in a rank-blended score comes out
 * identical (or near-identical) regardless of whether the underlying talent
 * gap is huge or negligible -- tiering on that signal degenerates to an
 * arbitrary tie-break (see .agent/memory/lessons.md). Z-scores preserve the
 * real relative spacing within each metric's own distribution instead.
 */
function zScoreMap(values: Map<string, number>, invert = false): Map<string, number> {
  const nums = [...values.values()];
  const mean = nums.reduce((sum, v) => sum + v, 0) / nums.length;
  const variance = nums.reduce((sum, v) => sum + (v - mean) ** 2, 0) / nums.length;
  const stddev = Math.sqrt(variance);

  const sign = invert ? -1 : 1;
  const zById = new Map<string, number>();
  for (const [id, value] of values) {
    zById.set(id, stddev === 0 ? 0 : (sign * (value - mean)) / stddev);
  }
  return zById;
}

/**
 * Given cluster centroids (sorted descending, matching `sorted`'s order),
 * returns the boundary index of every cluster except the last -- the last
 * point whose value is still closer to centroid c than to centroid c+1.
 * Guarantees each cluster gets at least one point and boundaries strictly
 * increase, since both `sorted` and `centroids` are monotonic.
 */
function boundariesFromCentroids(sorted: number[], centroids: number[]): number[] {
  const n = sorted.length;
  const boundaries: number[] = [];
  let start = 0;
  for (let c = 0; c < centroids.length - 1; c++) {
    const midpoint = (centroids[c] + centroids[c + 1]) / 2;
    let end = start;
    while (end < n - 1 && sorted[end + 1] >= midpoint) end++;
    boundaries.push(Math.max(end, start));
    start = boundaries[boundaries.length - 1] + 1;
  }
  return boundaries;
}

/**
 * Tier boundaries via 1D k-means (Lloyd's algorithm, up to MAX_TIERS
 * clusters) -- replaces an earlier "top-5-largest-gaps" approach that broke
 * down at real scale. With one small elite cluster and a large, gradually
 * declining middle mass (the normal shape of any real ranking), the biggest
 * RAW gaps concentrate at the extremes, starving the middle of boundaries
 * entirely: on a real 797-player dataset, tier 2 alone absorbed 758 of them
 * (see .agent/memory/lessons.md). k-means instead minimizes within-cluster
 * variance across the *whole* distribution, so tiers stay meaningful at any
 * list size, from a 9-player test fixture to hundreds of real players.
 *
 * 1D k-means on sorted data always yields contiguous clusters (a well-known
 * property), so centroids stay ordered and this returns the same "boundary
 * index" contract `assignTiers` already expects -- no caller changes needed.
 * Deterministic (evenly-spaced percentile seeding, not random), so it's
 * reproducible and testable rather than seed-dependent.
 */
function computeTierBoundaries(sortedValueScores: number[]): number[] {
  const n = sortedValueScores.length;
  const k = Math.min(MAX_TIERS, n);
  if (k <= 1) return [];

  let centroids = Array.from({ length: k }, (_, i) => sortedValueScores[Math.floor((i * n) / k)]);

  for (let iter = 0; iter < 25; iter++) {
    const boundaries = boundariesFromCentroids(sortedValueScores, centroids);
    let start = 0;
    const nextCentroids = [...boundaries, n - 1].map((end) => {
      let sum = 0;
      for (let i = start; i <= end; i++) sum += sortedValueScores[i];
      const centroid = sum / (end - start + 1);
      start = end + 1;
      return centroid;
    });

    const converged = nextCentroids.every((c, i) => Math.abs(c - centroids[i]) < 1e-9);
    centroids = nextCentroids;
    if (converged) break;
  }

  return boundariesFromCentroids(sortedValueScores, centroids);
}

function assignTiers(count: number, boundaries: number[]): number[] {
  const tiers: number[] = [];
  let currentTier = 1;
  let nextBoundaryPos = 0;

  for (let i = 0; i < count; i++) {
    if (nextBoundaryPos < boundaries.length && i > boundaries[nextBoundaryPos]) {
      currentTier += 1;
      nextBoundaryPos += 1;
    }
    tiers.push(currentTier);
  }

  return tiers;
}

/**
 * VORP + ADP blend, per FR1.3 / IMPLEMENTATION_PLAN.md:
 * 1. pointsPerGame per player from scoring.ts -- every position now has a
 *    real formula (DST/K included, via `computePointsPerGame`'s dispatch;
 *    see scoring.ts's `calculateDstSeasonPoints`/`calculateKickerSeasonPoints`).
 *    Computed for all six positions regardless of step 2 below.
 * 2. VORP for QB/RB/WR/TE only, against a replacement baseline derived from
 *    roster construction x team count -- DST/K deliberately excluded from
 *    VORP itself; see STATS_ELIGIBLE_POSITIONS's doc comment for why
 *    (year-over-year defensive/kicking stats aren't predictive enough to
 *    compete with skill-position VORP without badly overrating them).
 * 3. ADP value among players with a non-null ADP for the configured scoring type,
 *    read from the team-count bucket nearest config.teamCount (8/10/12/14 -- FFC
 *    has no data for the others).
 * 4. Blend: 50/50 z-scored VORP + z-scored (inverted) ADP when both exist
 *    (QB/RB/WR/TE only); 100% ADP otherwise (DST/K always, plus rookies or
 *    anyone else missing a computed VORP). A player with NEITHER (no stats,
 *    no ADP match in any bucket -- e.g. a rookie `refresh-data.ts` kept
 *    only via a real depth-chart slot, not ADP) has nothing to rank on, but
 *    is still shown, not dropped -- see the `unranked` handling below.
 *    Z-scores, not rank positions -- see zScoreMap's doc comment for why
 *    rank-blending breaks tiering.
 * 5. Sort descending by valueScore.
 * 6. Tier via 1D k-means on the sorted valueScore distribution (<=6 tiers) --
 *    see `computeTierBoundaries`'s doc comment for why this replaced an
 *    earlier "largest gaps" approach that broke down at real scale.
 * 7. Players with no ranking signal at all are appended after tiering,
 *    landing in the SAME tier number as the worst-ranked evaluated player
 *    (not a 7th tier, not sorted ahead of anyone the algorithm actually
 *    evaluated) -- deliberately excluded from the k-means input in step 6,
 *    since a cluster of identical sentinel values would distort tier
 *    boundaries for everyone else. "Findable, not ranked": still shown,
 *    filterable by position, searchable by name; PPG/ADP just read "--".
 */
export function buildRankings(
  records: StaticPlayerRecord[],
  config: DraftConfig,
  statuses: SleeperPlayerStatus[] = [],
): Player[] {
  const statusById = new Map(statuses.map((status) => [status.id, status]));

  const ppgEntries: PpgEntry[] = records.map((record) => ({
    record,
    pointsPerGame: computePointsPerGame(record, config.scoringType),
  }));

  const replacementValues = computeReplacementValues(ppgEntries, config);

  const vorpById = new Map<string, number>();
  for (const entry of ppgEntries) {
    if (!STATS_ELIGIBLE_POSITIONS.includes(entry.record.position) || entry.pointsPerGame === null) {
      continue;
    }
    const replacementValue = replacementValues[entry.record.position];
    if (replacementValue === undefined) continue;
    vorpById.set(entry.record.id, entry.pointsPerGame - replacementValue);
  }

  const adpValueById = computeAdpValues(records, config);
  const adpRankById = computeAdpRanks(adpValueById); // display-only (Player.adpRank)
  const vorpZById = zScoreMap(vorpById);
  const adpZById = zScoreMap(adpValueById, /* invert */ true); // lower ADP = better -> higher z

  interface Blended {
    entry: PpgEntry;
    vorp: number | null;
    adpRank: number | null;
    adpValue: number | null;
    valueScore: number;
  }

  const blended: Blended[] = [];
  const unranked: PpgEntry[] = []; // neither vorp nor adp -- see step 7 in the doc comment above
  for (const entry of ppgEntries) {
    const id = entry.record.id;
    const vorp = vorpById.get(id) ?? null;
    const vorpZ = vorpZById.get(id) ?? null;
    const adpZ = adpZById.get(id) ?? null;

    let valueScore: number;
    if (vorpZ !== null && adpZ !== null) {
      valueScore = 0.5 * vorpZ + 0.5 * adpZ;
    } else if (adpZ !== null) {
      // No VORP (rookie/DST/K, or a stats-eligible player unranked in ADP): 100% ADP weight.
      valueScore = adpZ;
    } else if (vorpZ !== null) {
      // Spec gap: a stats-eligible player with VORP but no ADP rank for this format
      // isn't one of the two blend cases the algorithm spells out. Falling back to
      // 100% VORP weight here (symmetric with the ADP-only fallback above) rather than
      // excluding them, since they still have a legitimate stats-based signal to rank on.
      valueScore = vorpZ;
    } else {
      unranked.push(entry);
      continue;
    }

    blended.push({
      entry,
      vorp,
      adpRank: adpRankById.get(id) ?? null,
      adpValue: adpValueById.get(id) ?? null,
      valueScore,
    });
  }

  blended.sort((a, b) => b.valueScore - a.valueScore);

  const valueScores = blended.map((b) => b.valueScore);
  const boundaries = computeTierBoundaries(valueScores);
  const tiers = assignTiers(blended.length, boundaries);

  const rankedPlayers: Player[] = blended.map((b, index) => {
    const status = statusById.get(b.entry.record.id);
    const record = b.entry.record;
    return {
      id: record.id,
      name: record.name,
      position: record.position,
      team: status?.team ?? record.team,
      byeWeek: record.byeWeek,
      injuryStatus: status?.injuryStatus ?? null,
      adpRank: b.adpRank,
      adpValue: b.adpValue,
      pointsPerGame: b.entry.pointsPerGame,
      projectedPoints: record.projectedPoints[config.scoringType],
      vorp: b.vorp,
      valueScore: valueScores[index],
      tier: tiers[index],
    };
  });

  // Same tier number as the worst-ranked evaluated player above (not a 7th
  // tier) -- `tiers` is built in the same best-to-worst order as `blended`,
  // so its last entry is guaranteed the highest (worst) tier number.
  // Falls back to 1 only if there were no evaluated players at all.
  const bottomTier = tiers.length > 0 ? tiers[tiers.length - 1] : 1;
  const unrankedPlayers: Player[] = [...unranked]
    .sort((a, b) => a.record.name.localeCompare(b.record.name))
    .map((entry) => {
      const status = statusById.get(entry.record.id);
      const record = entry.record;
      return {
        id: record.id,
        name: record.name,
        position: record.position,
        team: status?.team ?? record.team,
        byeWeek: record.byeWeek,
        injuryStatus: status?.injuryStatus ?? null,
        adpRank: null,
        adpValue: null,
        pointsPerGame: entry.pointsPerGame,
        projectedPoints: record.projectedPoints[config.scoringType],
        vorp: null,
        valueScore: Number.NEGATIVE_INFINITY,
        tier: bottomTier,
      };
    });

  return [...rankedPlayers, ...unrankedPlayers];
}
