import { describe, expect, it } from "vitest";
import { buildRankings, snapToSupportedTeamCount } from "@/lib/rankings";
import { DEFAULT_RECOMMENDATION_SETTINGS } from "@/lib/types";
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

/** No fixture in this file exercises projectedPoints (display-only, doesn't affect VORP/ranking -- the thing these tests are about), so every record gets the same empty placeholder. */
function noProjection(): StaticPlayerRecord["projectedPoints"] {
  return { standard: null, "half-ppr": null, ppr: null };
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
  rounds: 6,
  recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
};

const records: StaticPlayerRecord[] = [
  {
    id: "rb1",
    name: "RB One",
    position: "RB",
    team: "AAA",
    adp: adp(1),
    seasonStats: [season({ rushYards: 180 })], // 180/10 = 18 ppg
    dstSeasonStats: [],
    kickerSeasonStats: [],
    byeWeek: 5,
    projectedPoints: noProjection(),
  },
  {
    id: "wr1",
    name: "WR One",
    position: "WR",
    team: "BBB",
    adp: adp(2),
    seasonStats: [season({ recYards: 160 })], // 160/10 = 16 ppg
    dstSeasonStats: [],
    kickerSeasonStats: [],
    byeWeek: 6,
    projectedPoints: noProjection(),
  },
  {
    id: "dst1",
    name: "DST One",
    position: "DST",
    team: "CCC",
    adp: adp(3),
    seasonStats: [], // DST doesn't use this field at all -- see dstSeasonStats
    dstSeasonStats: [], // deliberately empty -- ADP-only fallback keeps this fixture's hand-derived math intact
    kickerSeasonStats: [],
    byeWeek: 7,
    projectedPoints: noProjection(),
  },
  {
    id: "qb1",
    name: "QB One",
    position: "QB",
    team: "DDD",
    adp: adp(4),
    seasonStats: [season({ passYards: 500 })], // 500/25 = 20 ppg
    dstSeasonStats: [],
    kickerSeasonStats: [],
    byeWeek: 8,
    projectedPoints: noProjection(),
  },
  {
    id: "rb2",
    name: "RB Two",
    position: "RB",
    team: "EEE",
    adp: adp(5),
    seasonStats: [season({ rushYards: 60 })], // 60/10 = 6 ppg
    dstSeasonStats: [],
    kickerSeasonStats: [],
    byeWeek: 9,
    projectedPoints: noProjection(),
  },
  {
    id: "wr2",
    name: "WR Two",
    position: "WR",
    team: "FFF",
    adp: adp(6),
    seasonStats: [season({ recYards: 40 })], // 40/10 = 4 ppg
    dstSeasonStats: [],
    kickerSeasonStats: [],
    byeWeek: 10,
    projectedPoints: noProjection(),
  },
  {
    id: "te1",
    name: "TE One",
    position: "TE",
    team: "GGG",
    adp: adp(7),
    seasonStats: [season({ recYards: 120 })], // 120/10 = 12 ppg
    dstSeasonStats: [],
    kickerSeasonStats: [],
    byeWeek: 11,
    projectedPoints: noProjection(),
  },
  {
    id: "rookie-wr",
    name: "Rookie WR",
    position: "WR",
    team: "HHH",
    adp: adp(8),
    seasonStats: [], // rookie: no prior-season stats
    dstSeasonStats: [],
    kickerSeasonStats: [],
    byeWeek: 12,
    projectedPoints: noProjection(),
  },
  {
    id: "k1",
    name: "K One",
    position: "K",
    team: "III",
    adp: adp(9),
    seasonStats: [], // K doesn't use this field at all -- see kickerSeasonStats
    dstSeasonStats: [],
    kickerSeasonStats: [], // deliberately empty -- ADP-only fallback keeps this fixture's hand-derived math intact
    byeWeek: 13,
    projectedPoints: noProjection(),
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

describe("buildRankings -- projectedPoints (display-only)", () => {
  // adp() (this file's shared helper) only fills the "standard" format --
  // fine for the rest of this file (always tested under config's
  // scoringType: "standard"), but this test switches scoringType, so every
  // format needs a real ADP value or the player has no ranking signal at
  // all under "ppr" and gets filtered out of buildRankings' output entirely.
  function allFormatsAdp(value: number): StaticPlayerRecord["adp"] {
    const forFormat = { standard: value, "half-ppr": value, ppr: value };
    return { 8: forFormat, 10: forFormat, 12: forFormat, 14: forFormat };
  }

  it("selects the configured scoring type's projection, and is null when the source had no entry", () => {
    const withProjection: StaticPlayerRecord = {
      id: "proj1",
      name: "Projected Player",
      position: "RB",
      team: "AAA",
      adp: allFormatsAdp(1),
      seasonStats: [],
      dstSeasonStats: [],
      kickerSeasonStats: [],
      byeWeek: 5,
      projectedPoints: { standard: 180.2, "half-ppr": 210.4, ppr: 240.6 },
    };
    const noProjectionRecord: StaticPlayerRecord = {
      id: "proj2",
      name: "Unprojected Player",
      position: "RB",
      team: "BBB",
      adp: allFormatsAdp(2),
      seasonStats: [],
      dstSeasonStats: [],
      kickerSeasonStats: [],
      byeWeek: 6,
      projectedPoints: noProjection(),
    };

    const pprConfig: DraftConfig = { ...config, scoringType: "ppr" };
    const pprPlayers = buildRankings([withProjection, noProjectionRecord], pprConfig);
    const pprById = new Map(pprPlayers.map((p) => [p.id, p]));
    expect(pprById.get("proj1")?.projectedPoints).toBe(240.6);
    expect(pprById.get("proj2")?.projectedPoints).toBeNull();

    // Same records, different scoringType -- picks a different number from
    // the same StaticPlayerRecord, same field-selection pattern as PPG's own
    // scoring-type dependence.
    const standardConfig: DraftConfig = { ...config, scoringType: "standard" };
    const standardPlayers = buildRankings([withProjection, noProjectionRecord], standardConfig);
    expect(standardPlayers.find((p) => p.id === "proj1")?.projectedPoints).toBe(180.2);
  });

  it("never affects vorp/valueScore/tier -- display-only, per its doc comment", () => {
    // "records"/"config" (this file's main fixture) all use noProjection();
    // this file's other buildRankings-output tests already pin exact vorp/
    // valueScore/tier values for that fixture -- if projectedPoints leaked
    // into that math, at least one of them would already be failing.
    // Belt-and-suspenders direct check that giving one player a real
    // projection doesn't move anyone's valueScore/tier at all.
    const withRealProjection = records.map((r) =>
      r.id === "rb1" ? { ...r, projectedPoints: { standard: 999, "half-ppr": 999, ppr: 999 } } : r,
    );
    const baseline = buildRankings(records, config);
    const withProjection = buildRankings(withRealProjection, config);
    expect(withProjection.map((p) => ({ id: p.id, valueScore: p.valueScore, tier: p.tier }))).toEqual(
      baseline.map((p) => ({ id: p.id, valueScore: p.valueScore, tier: p.tier })),
    );
  });
});

describe("buildRankings -- unranked players (no stats, no ADP in any bucket)", () => {
  // All 12 (teamCount x format) buckets null -- distinct from adp()'s
  // "standard" filled, everything else null" fixture, which still gives a
  // player real ADP signal under "standard" scoring.
  function noAdp(): StaticPlayerRecord["adp"] {
    const emptyFormat = { standard: null, "half-ppr": null, ppr: null };
    return { 8: emptyFormat, 10: emptyFormat, 12: emptyFormat, 14: emptyFormat };
  }

  function unrankedRecord(id: string, name: string): StaticPlayerRecord {
    return {
      id,
      name,
      position: "WR",
      team: "ZZZ",
      adp: noAdp(),
      seasonStats: [], // rookie -- no prior-season stats
      dstSeasonStats: [],
      kickerSeasonStats: [],
      byeWeek: null,
      projectedPoints: noProjection(),
    };
  }

  it("is shown, not silently dropped, with -- for everything the algorithm has no signal on", () => {
    const withUnranked = [...records, unrankedRecord("depth-rookie", "Depth Rookie")];
    const players = buildRankings(withUnranked, config);
    const rookie = players.find((p) => p.id === "depth-rookie");

    expect(rookie).toBeDefined();
    expect(rookie?.pointsPerGame).toBeNull();
    expect(rookie?.adpValue).toBeNull();
    expect(rookie?.adpRank).toBeNull();
    expect(rookie?.vorp).toBeNull();
  });

  it("lands in the same tier as the worst-ranked evaluated player, not a 7th tier or ahead of anyone real", () => {
    const baseline = buildRankings(records, config);
    const worstRealTier = baseline[baseline.length - 1].tier;

    const withUnranked = [...records, unrankedRecord("depth-rookie", "Depth Rookie")];
    const players = buildRankings(withUnranked, config);
    const rookie = players.find((p) => p.id === "depth-rookie")!;

    expect(rookie.tier).toBe(worstRealTier);
    // Sorts after every evaluated player, not intermixed by array position.
    expect(players.indexOf(rookie)).toBe(players.length - 1);
  });

  it("does not affect tiering/valueScore for any evaluated player -- excluded from the k-means input", () => {
    const baseline = buildRankings(records, config);
    const withUnranked = buildRankings(
      [...records, unrankedRecord("depth-rookie", "Depth Rookie")],
      config,
    );
    const withoutRookie = withUnranked.filter((p) => p.id !== "depth-rookie");

    expect(withoutRookie.map((p) => ({ id: p.id, valueScore: p.valueScore, tier: p.tier }))).toEqual(
      baseline.map((p) => ({ id: p.id, valueScore: p.valueScore, tier: p.tier })),
    );
  });

  it("sorts multiple unranked players by name", () => {
    const withUnranked = [
      ...records,
      unrankedRecord("z-rookie", "Zed Rookie"),
      unrankedRecord("a-rookie", "Amy Rookie"),
    ];
    const players = buildRankings(withUnranked, config);
    const unrankedIds = players
      .filter((p) => p.id === "z-rookie" || p.id === "a-rookie")
      .map((p) => p.id);

    expect(unrankedIds).toEqual(["a-rookie", "z-rookie"]);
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
    dstSeasonStats: [],
    kickerSeasonStats: [],
    byeWeek: null,
    projectedPoints: noProjection(),
  }));

  const config: DraftConfig = {
    teamCount: 12,
    pickSlot: 1,
    scoringType: "standard",
    rosterSlots: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, DST: 1, K: 1, BENCH: 6 },
    rounds: 15,
    recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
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
    rounds: 2,
    recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
  };

  const twoRbsOneWithNullAdp: StaticPlayerRecord[] = [
    {
      id: "rb-with-adp",
      name: "RB With ADP",
      position: "RB",
      team: "AAA",
      adp: adp(1),
      seasonStats: [season({ rushYards: 100 })], // 10 ppg
      dstSeasonStats: [],
      kickerSeasonStats: [],
      byeWeek: 1,
      projectedPoints: noProjection(),
    },
    {
      id: "rb-no-adp",
      name: "RB No ADP",
      position: "RB",
      team: "BBB",
      adp: adp(null), // unranked in this format
      seasonStats: [season({ rushYards: 50 })], // 5 ppg
      dstSeasonStats: [],
      kickerSeasonStats: [],
      byeWeek: 2,
      projectedPoints: noProjection(),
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

describe("buildRankings -- DST/K get real pointsPerGame but deliberately no VORP", () => {
  // computePointsPerGame's dispatch (rankings.ts) computes real DST/K
  // per-game points from dstSeasonStats/kickerSeasonStats -- that part
  // works for every position. But VORP itself stays QB/RB/WR/TE-only by
  // design: giving DST/K a real VORP was tried and reverted after a stress
  // test showed it made a bot draft a defense in round 2 (year-over-year
  // defensive/kicking stats aren't predictive enough to compete with
  // skill-position VORP -- see STATS_ELIGIBLE_POSITIONS's doc comment).
  // pointsPerGame stays available for RecommendationPanel's DST/K
  // within-position tie-break instead of driving cross-position ranking.
  const config: DraftConfig = {
    teamCount: 2,
    pickSlot: 1,
    scoringType: "standard",
    rosterSlots: { QB: 0, RB: 0, WR: 0, TE: 0, FLEX: 0, DST: 1, K: 1, BENCH: 0 },
    rounds: 2,
    recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
  };

  function dst(id: string, sacks: number, adpValue: number): StaticPlayerRecord {
    return {
      id,
      name: id,
      position: "DST",
      team: id.toUpperCase(),
      adp: adp(adpValue),
      seasonStats: [],
      dstSeasonStats: [
        {
          season: 2025,
          gamesPlayed: 1,
          sacks,
          interceptions: 0,
          fumbleRecoveries: 0,
          defensiveTds: 0,
          specialTeamsTds: 0,
          safeties: 0,
          pointsAllowedByTier: {
            shutout: 0,
            oneToSix: 0,
            sevenToThirteen: 0,
            fourteenToTwenty: 0,
            twentyOneToTwentySeven: 0,
            twentyEightToThirtyFour: 0,
            thirtyFivePlus: 0,
          },
        },
      ],
      kickerSeasonStats: [],
      byeWeek: null,
      projectedPoints: noProjection(),
    };
  }

  function kicker(id: string, patMade: number, adpValue: number): StaticPlayerRecord {
    return {
      id,
      name: id,
      position: "K",
      team: "ZZZ",
      adp: adp(adpValue),
      seasonStats: [],
      dstSeasonStats: [],
      kickerSeasonStats: [{ season: 2025, gamesPlayed: 1, patMade, fgMade0to39: 0, fgMade40to49: 0, fgMade50Plus: 0 }],
      byeWeek: null,
      projectedPoints: noProjection(),
    };
  }

  // dst-good: 5 sacks -> 5 ppg. dst-replacement: 1 sack -> 1 ppg (the
  // replacement baseline, since replacementCount = teamCount*DST slots = 2,
  // picking the 2nd-best of a 2-player pool). Same shape for kickers via PATs.
  const records: StaticPlayerRecord[] = [
    dst("dst-good", 5, 1),
    dst("dst-replacement", 1, 3),
    kicker("k-good", 5, 2),
    kicker("k-replacement", 1, 4),
  ];

  it("computes real pointsPerGame for a DST from dstSeasonStats, but leaves vorp null", () => {
    const players = buildRankings(records, config);
    const dstGood = players.find((p) => p.id === "dst-good");
    expect(dstGood?.pointsPerGame).toBe(5); // 5 sacks * 1pt / 1 game
    expect(dstGood?.vorp).toBeNull();
  });

  it("computes real pointsPerGame for a kicker from kickerSeasonStats, but leaves vorp null", () => {
    const players = buildRankings(records, config);
    const kGood = players.find((p) => p.id === "k-good");
    expect(kGood?.pointsPerGame).toBe(5); // 5 PATs * 1pt / 1 game
    expect(kGood?.vorp).toBeNull();
  });

  it("ranks DST by ADP alone, not real stats -- a worse defense with better ADP still outranks a better defense with worse ADP", () => {
    // Deliberately conflicting signals: bad-stats-good-adp has the WORSE
    // sack total but the BETTER (lower) ADP value; good-stats-bad-adp is the
    // reverse. If DST's valueScore were still influenced by real stats,
    // good-stats-bad-adp could win here -- it doesn't, because DST/K are
    // 100% ADP for valueScore, full stop.
    const conflicting: StaticPlayerRecord[] = [
      dst("bad-stats-good-adp", 1, 1),
      dst("good-stats-bad-adp", 10, 5),
    ];
    const players = buildRankings(conflicting, config);
    const badStatsGoodAdp = players.find((p) => p.id === "bad-stats-good-adp")!;
    const goodStatsBadAdp = players.find((p) => p.id === "good-stats-bad-adp")!;
    expect(badStatsGoodAdp.valueScore).toBeGreaterThan(goodStatsBadAdp.valueScore);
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
