import { calculatePointsPerGame } from "@/lib/scoring";
import type {
  DraftConfig,
  Player,
  Position,
  SleeperPlayerStatus,
  StaticPlayerRecord,
  SupportedTeamCount,
} from "@/lib/types";

/** Positions with computed per-season stats in v1; DST/K always fall back to ADP-only. */
const STATS_ELIGIBLE_POSITIONS: readonly Position[] = ["QB", "RB", "WR", "TE"];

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
const MAX_TIER_BOUNDARIES = MAX_TIERS - 1;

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
 * between RB and WR only -- QB and TE get no flex share.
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
 * Ranks (1 = best) players with a non-null ADP for `scoringType`, ascending by
 * ADP value, read from the team-count bucket nearest `config.teamCount` --
 * ADP genuinely varies by league size, so a 10-team draft reads 10-team ADP,
 * not a fixed baseline (see SupportedTeamCount in types.ts).
 */
function computeAdpRanks(records: StaticPlayerRecord[], config: DraftConfig): Map<string, number> {
  const teamCountBucket = snapToSupportedTeamCount(config.teamCount);
  const adpOf = (record: StaticPlayerRecord) => record.adp[teamCountBucket][config.scoringType];

  const ranked = records
    .filter((record) => adpOf(record) !== null)
    .sort((a, b) => (adpOf(a) as number) - (adpOf(b) as number));

  const adpRankById = new Map<string, number>();
  ranked.forEach((record, index) => adpRankById.set(record.id, index + 1));
  return adpRankById;
}

/** Ranks (1 = best) players by VORP descending, across all positions combined. */
function computeVorpRanks(vorpById: Map<string, number>): Map<string, number> {
  const ranked = [...vorpById.entries()].sort((a, b) => b[1] - a[1]);
  const vorpRankById = new Map<string, number>();
  ranked.forEach(([id], index) => vorpRankById.set(id, index + 1));
  return vorpRankById;
}

/**
 * Tier boundaries: indices (into the sorted-descending player list) of the
 * up-to-5 largest value-score gaps. A boundary at index i means "a new tier
 * starts right after player i". Returned sorted ascending.
 */
function computeTierBoundaries(sortedValueScores: number[]): number[] {
  const gaps: { index: number; gap: number }[] = [];
  for (let i = 0; i < sortedValueScores.length - 1; i++) {
    gaps.push({ index: i, gap: sortedValueScores[i] - sortedValueScores[i + 1] });
  }

  return gaps
    .sort((a, b) => b.gap - a.gap)
    .slice(0, MAX_TIER_BOUNDARIES)
    .map((g) => g.index)
    .sort((a, b) => a - b);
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
 * 1. pointsPerGame per player from scoring.ts.
 * 2. VORP per stats-eligible position (QB/RB/WR/TE with non-null pointsPerGame),
 *    against a replacement baseline derived from roster construction x team count.
 * 3. ADP rank among players with a non-null ADP for the configured scoring type,
 *    read from the team-count bucket nearest config.teamCount (8/10/12/14 -- FFC
 *    has no data for the others).
 * 4. Blend: 50/50 vorpRank+adpRank when both exist; 100% adpRank when only ADP
 *    exists (rookies, DST, K, or stats-eligible players unranked in ADP);
 *    excluded entirely when neither exists.
 * 5. Sort descending by valueScore.
 * 6. Tier via the 5 largest gaps in the sorted valueScore distribution (<=6 tiers).
 */
export function buildRankings(
  records: StaticPlayerRecord[],
  config: DraftConfig,
  statuses: SleeperPlayerStatus[] = [],
): Player[] {
  const statusById = new Map(statuses.map((status) => [status.id, status]));

  const ppgEntries: PpgEntry[] = records.map((record) => ({
    record,
    pointsPerGame: calculatePointsPerGame(record.seasonStats, config.scoringType),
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

  const adpRankById = computeAdpRanks(records, config);
  const vorpRankById = computeVorpRanks(vorpById);

  interface Blended {
    entry: PpgEntry;
    vorp: number | null;
    adpRank: number | null;
    blendedRank: number;
  }

  const blended: Blended[] = [];
  for (const entry of ppgEntries) {
    const id = entry.record.id;
    const vorp = vorpById.get(id) ?? null;
    const adpRank = adpRankById.get(id) ?? null;
    const vorpRank = vorpRankById.get(id) ?? null;

    let blendedRank: number;
    if (vorp !== null && vorpRank !== null && adpRank !== null) {
      blendedRank = 0.5 * vorpRank + 0.5 * adpRank;
    } else if (adpRank !== null) {
      // No VORP (rookie/DST/K, or a stats-eligible player unranked in ADP): 100% ADP weight.
      blendedRank = adpRank;
    } else if (vorpRank !== null) {
      // Spec gap: a stats-eligible player with VORP but no ADP rank for this format
      // isn't one of the two blend cases the algorithm spells out. Falling back to
      // 100% VORP weight here (symmetric with the ADP-only fallback above) rather than
      // excluding them, since they still have a legitimate stats-based signal to rank on.
      blendedRank = vorpRank;
    } else {
      continue; // neither vorp nor adpRank -- nothing to rank on, excluded
    }

    blended.push({ entry, vorp, adpRank, blendedRank });
  }

  blended.sort((a, b) => a.blendedRank - b.blendedRank);

  const valueScores = blended.map((b) => -b.blendedRank);
  const boundaries = computeTierBoundaries(valueScores);
  const tiers = assignTiers(blended.length, boundaries);

  return blended.map((b, index) => {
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
      pointsPerGame: b.entry.pointsPerGame,
      vorp: b.vorp,
      valueScore: valueScores[index],
      tier: tiers[index],
    };
  });
}
