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
 * blendedRank = 0.5*vorpRank + 0.5*adpRank when both exist, else the lone rank that exists:
 *   RB1:      0.5*1+0.5*1 = 1.0
 *   WR1:      0.5*2+0.5*2 = 2.0
 *   DST1:     adp-only    = 3.0
 *   QB1:      0.5*3+0.5*4 = 3.5
 *   RB2:      0.5*4+0.5*5 = 4.5
 *   WR2:      0.5*5+0.5*6 = 5.5
 *   TE1:      0.5*6+0.5*7 = 6.5
 *   RookieWR: adp-only    = 8.0
 *   K1:       adp-only    = 9.0
 *
 * valueScore = -blendedRank, already descending in the order above (no re-sort needed).
 * Consecutive gaps: [1.0, 1.0, 0.5, 1.0, 1.0, 1.0, 1.5, 1.0].
 * The 1.5 gap (between TE1 and RookieWR) is uniquely the largest -- the deliberate cliff between
 * the last stats-backed player and the ADP-only tail (rookie/DST/K). It must always survive into
 * the top-5-boundaries selection since no other gap ties or exceeds it.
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

  it("falls back to ADP-only ranking for stats-less players (DST, rookie, K)", () => {
    for (const id of ["dst1", "rookie-wr", "k1"]) {
      const player = byId.get(id);
      expect(player?.pointsPerGame).toBeNull();
      expect(player?.vorp).toBeNull();
      expect(player?.adpRank).not.toBeNull();
    }
    // DST1's adpRank (3) drives its blendedRank (3.0) directly -- 100% ADP weight.
    expect(byId.get("dst1")?.adpRank).toBe(3);
    expect(byId.get("dst1")?.valueScore).toBe(-3);
  });

  it("sorts best-to-worst by valueScore, matching the hand-computed blend", () => {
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
    expect(players.map((p) => p.valueScore)).toEqual([-1, -2, -3, -3.5, -4.5, -5.5, -6.5, -8, -9]);
  });

  it("places a tier boundary exactly at the deliberate 1.5 gap (TE1 -> RookieWR)", () => {
    const te1 = byId.get("te1");
    const rookieWr = byId.get("rookie-wr");
    expect(te1?.tier).toBeDefined();
    expect(rookieWr?.tier).toBeDefined();
    // The 1.5 gap is uniquely the largest in the distribution, so it must survive
    // into the top-5 boundary selection and separate these two into different tiers,
    // with the better player (TE1) landing in the earlier (lower-numbered) tier.
    expect(te1!.tier).toBeLessThan(rookieWr!.tier);
  });

  it("never produces more than 6 tiers", () => {
    const tiers = new Set(players.map((p) => p.tier));
    expect(tiers.size).toBeLessThanOrEqual(6);
    expect(Math.max(...players.map((p) => p.tier))).toBeLessThanOrEqual(6);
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
