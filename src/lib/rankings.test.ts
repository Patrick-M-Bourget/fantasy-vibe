import { describe, expect, it } from "vitest";
import { buildRankings, snapToSupportedTeamCount } from "@/lib/rankings";
import type { DraftConfig, PlayerSeasonStats, StaticPlayerRecord } from "@/lib/types";

function season(overrides: Partial<PlayerSeasonStats>): PlayerSeasonStats {
  return {
    season: 2025,
    gamesPlayed: 1,
    passYards: 0,
    passTds: 0,
    interceptions: 0,
    rushYards: 0,
    rushTds: 0,
    receptions: 0,
    recYards: 0,
    recTds: 0,
    fumblesLost: 0,
    ...overrides,
  };
}

/**
 * Fixture config below uses teamCount: 2 to keep VORP replacement-index math
 * in round numbers (unrelated to ADP team-count buckets). That snaps to the
 * 8-team ADP bucket -- so this helper fills every bucket with the same
 * "standard" value, keeping these tests decoupled from snapping specifics
 * (which get their own dedicated test below).
 */
function adp(standard: number | null): StaticPlayerRecord["adp"] {
  const forFormat = { standard, "half-ppr": null, ppr: null };
  return { 8: forFormat, 10: forFormat, 12: forFormat, 14: forFormat };
}

/**
 * Hand-built fixture, all standard-format, single season each, gamesPlayed: 1,
 * yards-only stat lines chosen for round points-per-game numbers.
 *
 * Config: teamCount 2, rosterSlots {QB:1, RB:1, WR:1, TE:1, FLEX:0, DST:1, K:1, BENCH:0}
 * -> flexShare = 0, so replacementCount per position = teamCount * that position's slots = 2 for every
 * stats-eligible position.
 *
 * Stats-eligible pools (sorted desc by ppg), replacementIndex = round(2)-1 = 1 clamped to [0, count-1]:
 *   QB: [QB1=20]                 (count 1 -> index clamps to 0) -> replacement = QB1(20) -> vorp QB1 = 0
 *   RB: [RB1=18, RB2=6]          (index 1)                      -> replacement = RB2(6)  -> vorp RB1=12, RB2=0
 *   WR: [WR1=16, WR2=4]          (index 1)                      -> replacement = WR2(4)  -> vorp WR1=12, WR2=0
 *   TE: [TE1=12]                 (count 1 -> index clamps to 0) -> replacement = TE1(12) -> vorp TE1 = 0
 *
 * vorpRank (desc by vorp, ties broken by insertion order RB1,WR1,QB1,RB2,WR2,TE1):
 *   RB1=1 (vorp 12), WR1=2 (vorp 12, tie loses to RB1's earlier insertion),
 *   QB1=3, RB2=4, WR2=5, TE1=6 (all vorp 0, tie order = insertion order)
 *
 * ADP (standard) set to exactly mirror intended rank 1..9, so adpRank == the adp value itself:
 *   RB1=1, WR1=2, DST1=3, QB1=4, RB2=5, WR2=6, TE1=7, RookieWR=8, K1=9
 * DST1/RookieWR/K1 have empty seasonStats -> pointsPerGame null -> vorp null -> ADP-only fallback.
 *
 * valueScore blends z-scored VORP with z-scored (inverted) ADP -- see zScoreMap's doc
 * comment in rankings.ts for why z-scores, not rank positions. Exact values below were
 * computed with a throwaway script (hand-deriving 9-way z-scores reliably by mental math
 * isn't realistic), not hand-derived -- verify by re-running the same zScoreMap logic
 * against these vorpById/adpById maps if this fixture ever changes:
 *   vorpById:  rb1=12, wr1=12, qb1=0, rb2=0, wr2=0, te1=0        (mean 4, stddev sqrt(32))
 *   adpById:   rb1=1, wr1=2, dst1=3, qb1=4, rb2=5, wr2=6, te1=7, rookie-wr=8, k1=9
 *                                                                (mean 5, stddev sqrt(60/9))
 *
 * valueScore (descending), computed via the formula above:
 *   rb1:       1.4817034504280309   (vorpZ 1.4142, adpZ 1.5492, avg)
 *   wr1:       1.28805428311766     (vorpZ 1.4142, adpZ 1.1619, avg)
 *   dst1:      0.7745966692414834   (adp-only)
 *   qb1:      -0.15990422328290288  (vorpZ -0.7071, adpZ 0.3873, avg)
 *   rb2:      -0.35355339059327373  (vorpZ -0.7071, adpZ 0, avg)
 *   wr2:      -0.5472025579036446   (vorpZ -0.7071, adpZ -0.3873, avg)
 *   te1:      -0.7408517252140154   (vorpZ -0.7071, adpZ -0.7746, avg)
 *   rookie-wr:-1.161895003862225    (adp-only)
 *   k1:       -1.5491933384829668   (adp-only)
 *
 * Tiers via 1D k-means (up to 6 clusters, see rankings.ts's computeTierBoundaries --
 * this replaced an earlier "top-5-gaps" approach that itself replaced rank-blending;
 * see lessons.md for both). Computed with the same throwaway script, not by hand:
 * boundaries land after indices [1, 2, 3, 5, 6] -> tiers [1,1,2,3,4,4,5,6,6]. Six
 * distinct tiers, hitting the cap, with rb1/wr1 (closest pair at the top) and
 * rb2/wr2 (closest pair in the middle) each correctly clustered together instead
 * of being arbitrarily split by a gap-counting rule.
 */
const config: DraftConfig = {
  teamCount: 2,
  pickSlot: 1,
  scoringType: "standard",
  rosterSlots: { QB: 1, RB: 1, WR: 1, TE: 1, FLEX: 0, DST: 1, K: 1, BENCH: 0 },
};

const records: StaticPlayerRecord[] = [
  {
    id: "rb1",
    name: "RB One",
    position: "RB",
    team: "AAA",
    adp: adp(1),
    seasonStats: [season({ rushYards: 180 })], // 180/10 = 18 ppg
    byeWeek: 5,
  },
  {
    id: "wr1",
    name: "WR One",
    position: "WR",
    team: "BBB",
    adp: adp(2),
    seasonStats: [season({ recYards: 160 })], // 160/10 = 16 ppg
    byeWeek: 6,
  },
  {
    id: "dst1",
    name: "DST One",
    position: "DST",
    team: "CCC",
    adp: adp(3),
    seasonStats: [], // DST: no computed stats in v1
    byeWeek: 7,
  },
  {
    id: "qb1",
    name: "QB One",
    position: "QB",
    team: "DDD",
    adp: adp(4),
    seasonStats: [season({ passYards: 500 })], // 500/25 = 20 ppg
    byeWeek: 8,
  },
  {
    id: "rb2",
    name: "RB Two",
    position: "RB",
    team: "EEE",
    adp: adp(5),
    seasonStats: [season({ rushYards: 60 })], // 60/10 = 6 ppg
    byeWeek: 9,
  },
  {
    id: "wr2",
    name: "WR Two",
    position: "WR",
    team: "FFF",
    adp: adp(6),
    seasonStats: [season({ recYards: 40 })], // 40/10 = 4 ppg
    byeWeek: 10,
  },
  {
    id: "te1",
    name: "TE One",
    position: "TE",
    team: "GGG",
    adp: adp(7),
    seasonStats: [season({ recYards: 120 })], // 120/10 = 12 ppg
    byeWeek: 11,
  },
  {
    id: "rookie-wr",
    name: "Rookie WR",
    position: "WR",
    team: "HHH",
    adp: adp(8),
    seasonStats: [], // rookie: no prior-season stats
    byeWeek: 12,
  },
  {
    id: "k1",
    name: "K One",
    position: "K",
    team: "III",
    adp: adp(9),
    seasonStats: [], // K: no computed stats in v1
    byeWeek: 13,
  },
];

describe("buildRankings", () => {
  const players = buildRankings(records, config);
  const byId = new Map(players.map((p) => [p.id, p]));

  it("includes every player (all have at least an ADP rank)", () => {
    expect(players).toHaveLength(9);
  });

  it("computes VORP correctly for the RB pool (replacement = 2nd-best RB)", () => {
    expect(byId.get("rb1")?.pointsPerGame).toBe(18);
    expect(byId.get("rb2")?.pointsPerGame).toBe(6);
    expect(byId.get("rb1")?.vorp).toBe(12); // 18 - 6 (replacement)
    expect(byId.get("rb2")?.vorp).toBe(0); // 6 - 6 (is the replacement)
  });

  it("computes VORP correctly for the WR pool", () => {
    expect(byId.get("wr1")?.vorp).toBe(12); // 16 - 4
    expect(byId.get("wr2")?.vorp).toBe(0); // 4 - 4
  });

  it("gives a single-player position pool vorp 0 (that player is its own replacement)", () => {
    expect(byId.get("qb1")?.vorp).toBe(0);
    expect(byId.get("te1")?.vorp).toBe(0);
  });

  it("exposes the raw ADP value (not just its rank) for display", () => {
    // The adp() fixture helper sets each player's standard ADP to exactly
    // their intended rank 1..9 -- adpValue should be that raw number,
    // distinct from adpRank (same value here only because of how this
    // fixture was constructed, not because they're the same field).
    expect(byId.get("rb1")?.adpValue).toBe(1);
    expect(byId.get("k1")?.adpValue).toBe(9);
    // Rookie has no seasonStats (pointsPerGame null) but does have an ADP
    // value -- the ADP-only fallback path, same field populated either way.
    expect(byId.get("rookie-wr")?.adpValue).toBe(8);
  });

  it("falls back to ADP-only ranking for stats-less players (DST, rookie, K)", () => {
    for (const id of ["dst1", "rookie-wr", "k1"]) {
      const player = byId.get(id);
      expect(player?.pointsPerGame).toBeNull();
      expect(player?.vorp).toBeNull();
      expect(player?.adpRank).not.toBeNull();
    }
    // DST1's ADP (3rd-best of 9) z-scores to ~0.7746 and drives its valueScore
    // directly -- 100% ADP weight, no VORP contribution.
    expect(byId.get("dst1")?.adpRank).toBe(3);
    expect(byId.get("dst1")?.valueScore).toBeCloseTo(0.7745966692414834, 10);
  });

  it("sorts best-to-worst by valueScore, matching the hand-computed z-score blend", () => {
    expect(players.map((p) => p.id)).toEqual([
      "rb1",
      "wr1",
      "dst1",
      "qb1",
      "rb2",
      "wr2",
      "te1",
      "rookie-wr",
      "k1",
    ]);
    const expected = [
      1.4817034504280309, 1.28805428311766, 0.7745966692414834, -0.15990422328290288,
      -0.35355339059327373, -0.5472025579036446, -0.7408517252140154, -1.161895003862225,
      -1.5491933384829668,
    ];
    players.forEach((p, i) => expect(p.valueScore).toBeCloseTo(expected[i], 10));
  });

  it("clusters tiers by k-means proximity, grouping the closest pairs together", () => {
    // rb1/wr1 (1.4817/1.2881, the closest pair at the top) cluster into tier 1;
    // rb2/wr2 (-0.3536/-0.5472, the closest pair in the middle) cluster into tier 4.
    // Every other player is far enough from its neighbors to get its own tier.
    expect(byId.get("rb1")?.tier).toBe(1);
    expect(byId.get("wr1")?.tier).toBe(1);
    expect(byId.get("dst1")?.tier).toBe(2);
    expect(byId.get("qb1")?.tier).toBe(3);
    expect(byId.get("rb2")?.tier).toBe(4);
    expect(byId.get("wr2")?.tier).toBe(4);
    expect(byId.get("te1")?.tier).toBe(5);
    expect(byId.get("rookie-wr")?.tier).toBe(6);
    expect(byId.get("k1")?.tier).toBe(6);
  });

  it("never produces more than 6 tiers", () => {
    const tiers = new Set(players.map((p) => p.tier));
    expect(tiers.size).toBeLessThanOrEqual(6);
    expect(Math.max(...players.map((p) => p.tier))).toBeLessThanOrEqual(6);
  });
});

describe("buildRankings -- tiering stays balanced at real scale (regression)", () => {
  // The actual bug this guards against: on a real 797-player dataset, the
  // *previous* tiering approach (top-5-largest-gaps) put 758 of them in a
  // single tier. A perfectly uniform ADP sequence (1, 2, 3, ..., 60) is a
  // minimal reproduction -- every consecutive gap is IDENTICAL after
  // z-scoring (a linear transform of an arithmetic sequence stays
  // arithmetic), which is exactly the degenerate shape that broke gap-based
  // tiering: with no gap standing out, "top 5 gaps" arbitrarily picks the
  // first 5 tied positions, dumping the remaining ~55 into one tier. k-means
  // instead partitions by proximity across the whole range, so a uniform
  // distribution should split into roughly equal-sized tiers.
  const PLAYER_COUNT = 60;
  const uniformAdpRecords: StaticPlayerRecord[] = Array.from({ length: PLAYER_COUNT }, (_, i) => ({
    id: `p${i}`,
    name: `Player ${i}`,
    position: "WR",
    team: "AAA",
    adp: adp(i + 1),
    seasonStats: [],
    byeWeek: null,
  }));

  const config: DraftConfig = {
    teamCount: 12,
    pickSlot: 1,
    scoringType: "standard",
    rosterSlots: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, DST: 1, K: 1, BENCH: 6 },
  };

  it("splits a uniform distribution into balanced tiers, not one dominant tier", () => {
    const players = buildRankings(uniformAdpRecords, config);
    expect(players).toHaveLength(PLAYER_COUNT);

    const tierSizes = new Map<number, number>();
    for (const p of players) tierSizes.set(p.tier, (tierSizes.get(p.tier) ?? 0) + 1);

    expect(tierSizes.size).toBe(6); // a uniform spread should actually use all 6 tiers
    // No tier should dominate -- the bug produced a tier with ~92% of players
    // (758/797); a healthy split of 60 uniform players keeps every tier well
    // under half.
    for (const size of tierSizes.values()) {
      expect(size).toBeLessThan(PLAYER_COUNT / 2);
    }
  });
});

describe("buildRankings -- vorp-only fallback (spec gap-fill)", () => {
  // The spec explicitly covers "both vorp + adpRank" and "adpRank only, no vorp," but not
  // the reverse: a stats-eligible player with a computed VORP who simply has no ADP entry
  // for the configured scoring format. We fall back to 100% VORP weight for that case
  // (symmetric with the ADP-only fallback) rather than excluding a player who has a real
  // stats-based signal to rank on.
  const configNoFlex: DraftConfig = {
    teamCount: 2,
    pickSlot: 1,
    scoringType: "standard",
    rosterSlots: { QB: 1, RB: 1, WR: 0, TE: 0, FLEX: 0, DST: 0, K: 0, BENCH: 0 },
  };

  const twoRbsOneWithNullAdp: StaticPlayerRecord[] = [
    {
      id: "rb-with-adp",
      name: "RB With ADP",
      position: "RB",
      team: "AAA",
      adp: adp(1),
      seasonStats: [season({ rushYards: 100 })], // 10 ppg
      byeWeek: 1,
    },
    {
      id: "rb-no-adp",
      name: "RB No ADP",
      position: "RB",
      team: "BBB",
      adp: adp(null), // unranked in this format
      seasonStats: [season({ rushYards: 50 })], // 5 ppg
      byeWeek: 2,
    },
  ];

  it("still ranks a stats-eligible player with no ADP entry, using vorpRank alone", () => {
    const players = buildRankings(twoRbsOneWithNullAdp, configNoFlex);
    expect(players).toHaveLength(2);
    const noAdp = players.find((p) => p.id === "rb-no-adp");
    expect(noAdp).toBeDefined();
    expect(noAdp?.adpRank).toBeNull();
    expect(noAdp?.vorp).not.toBeNull();
    expect(noAdp?.valueScore).not.toBeNull();
  });
});

describe("snapToSupportedTeamCount", () => {
  // FFC only publishes ADP for 8/10/12/14-team leagues (verified live against
  // the real API) -- every DraftConfig.teamCount 8-14 must land on one of those.
  it("passes through exact matches", () => {
    expect(snapToSupportedTeamCount(8)).toBe(8);
    expect(snapToSupportedTeamCount(10)).toBe(10);
    expect(snapToSupportedTeamCount(12)).toBe(12);
    expect(snapToSupportedTeamCount(14)).toBe(14);
  });

  it("snaps every unsupported count in the 8-14 config range to its nearest bucket", () => {
    expect(snapToSupportedTeamCount(9)).toBe(8);
    // 11 and 13 are exactly equidistant between two buckets -- ties resolve to
    // the smaller bucket (strict less-than keeps the first, lower candidate).
    expect(snapToSupportedTeamCount(11)).toBe(10);
    expect(snapToSupportedTeamCount(13)).toBe(12);
  });
});
