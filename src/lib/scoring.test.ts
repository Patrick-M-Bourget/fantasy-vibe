import { describe, expect, it } from "vitest";
import {
  calculateDstPointsPerGame,
  calculateDstSeasonPoints,
  calculateKickerPointsPerGame,
  calculateKickerSeasonPoints,
  calculatePointsPerGame,
  calculateSeasonPoints,
} from "@/lib/scoring";
import type { DstSeasonStats, KickerSeasonStats, PlayerSeasonStats } from "@/lib/types";

function seasonStats(overrides: Partial<PlayerSeasonStats>): PlayerSeasonStats {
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

function dstStats(overrides: Partial<DstSeasonStats>): DstSeasonStats {
  return {
    season: 2025,
    gamesPlayed: 1,
    sacks: 0,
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
    ...overrides,
  };
}

function kickerStats(overrides: Partial<KickerSeasonStats>): KickerSeasonStats {
  return {
    season: 2025,
    gamesPlayed: 1,
    patMade: 0,
    fgMade0to39: 0,
    fgMade40to49: 0,
    fgMade50Plus: 0,
    ...overrides,
  };
}

describe("calculateSeasonPoints", () => {
  // Hand-computed fixture exercising every scoring category at once:
  // passing: 250/25 + 2*4 - 1*2 = 10 + 8 - 2 = 16
  // rushing: 50/10 + 1*6 = 5 + 6 = 11
  // receiving (excl. receptions): 40/10 + 1*6 = 4 + 6 = 10
  // fumbles: 1 * -2 = -2
  // base total (0 pts/reception) = 16 + 11 + 10 - 2 = 35
  const stats = seasonStats({
    passYards: 250,
    passTds: 2,
    interceptions: 1,
    rushYards: 50,
    rushTds: 1,
    receptions: 5,
    recYards: 40,
    recTds: 1,
    fumblesLost: 1,
  });

  it("standard: 0 pts/reception -> base total of 35", () => {
    expect(calculateSeasonPoints(stats, "standard")).toBe(35);
  });

  it("half-ppr: 0.5 pts/reception -> 35 + 5*0.5 = 37.5", () => {
    expect(calculateSeasonPoints(stats, "half-ppr")).toBe(37.5);
  });

  it("ppr: 1 pt/reception -> 35 + 5*1 = 40", () => {
    expect(calculateSeasonPoints(stats, "ppr")).toBe(40);
  });

  it("passing-only fixture: 250 yds, 2 TD, 1 INT, 1 game -> 16 pts regardless of format", () => {
    const passingOnly = seasonStats({ passYards: 250, passTds: 2, interceptions: 1 });
    expect(calculateSeasonPoints(passingOnly, "standard")).toBe(16);
    expect(calculateSeasonPoints(passingOnly, "ppr")).toBe(16); // no receptions -> no format effect
  });
});

describe("calculatePointsPerGame", () => {
  it("returns null for an empty seasonStats array (rookies)", () => {
    expect(calculatePointsPerGame([], "ppr")).toBeNull();
  });

  it("single season: points-per-game = season points / gamesPlayed", () => {
    // 250 pass yards / 25 = 10 pts total, over 2 games -> 5 ppg
    const stats = seasonStats({ passYards: 250, gamesPlayed: 2 });
    expect(calculatePointsPerGame([stats], "standard")).toBe(5);
  });

  it("two seasons: recency-weighted blend, 0.7 most-recent + 0.3 older", () => {
    // Most recent (index 0): 500 pass yards, 1 game -> 20 ppg
    // Older (index 1): 250 pass yards, 1 game -> 10 ppg
    // blended = 0.7*20 + 0.3*10 = 14 + 3 = 17
    const recent = seasonStats({ season: 2025, passYards: 500, gamesPlayed: 1 });
    const older = seasonStats({ season: 2024, passYards: 250, gamesPlayed: 1 });
    expect(calculatePointsPerGame([recent, older], "ppr")).toBe(17);
  });

  it("games-played adjustment: fewer games played raises ppg for the same total", () => {
    const fourGames = seasonStats({ passYards: 500, gamesPlayed: 4 }); // 20 total pts / 4 = 5 ppg
    const twoGames = seasonStats({ passYards: 500, gamesPlayed: 2 }); // 20 total pts / 2 = 10 ppg
    expect(calculatePointsPerGame([fourGames], "standard")).toBe(5);
    expect(calculatePointsPerGame([twoGames], "standard")).toBe(10);
  });
});

describe("calculateDstSeasonPoints", () => {
  // turnovers: 3 sacks*1 + 2 interceptions*2 + 1 fumble recovery*2 = 3+4+2 = 9
  // touchdowns: (1 defensive + 0 special-teams) * 6 = 6
  // safeties: 1 * 2 = 2
  // points allowed: one game in the 1-6 bracket (worth 7) = 7
  // total = 9 + 6 + 2 + 7 = 24
  const stats = dstStats({
    sacks: 3,
    interceptions: 2,
    fumbleRecoveries: 1,
    defensiveTds: 1,
    safeties: 1,
    pointsAllowedByTier: {
      shutout: 0,
      oneToSix: 1,
      sevenToThirteen: 0,
      fourteenToTwenty: 0,
      twentyOneToTwentySeven: 0,
      twentyEightToThirtyFour: 0,
      thirtyFivePlus: 0,
    },
  });

  it("sums turnovers, touchdowns, safeties, and points-allowed tier points", () => {
    expect(calculateDstSeasonPoints(stats)).toBe(24);
  });

  it("credits special-teams TDs the same as defensive TDs", () => {
    const stTdOnly = dstStats({ specialTeamsTds: 2 });
    expect(calculateDstSeasonPoints(stTdOnly)).toBe(12); // 2 * 6
  });

  it("a shutout is worth more than any non-zero points-allowed bracket", () => {
    const shutout = dstStats({
      pointsAllowedByTier: {
        shutout: 1,
        oneToSix: 0,
        sevenToThirteen: 0,
        fourteenToTwenty: 0,
        twentyOneToTwentySeven: 0,
        twentyEightToThirtyFour: 0,
        thirtyFivePlus: 0,
      },
    });
    const blowoutLoss = dstStats({
      pointsAllowedByTier: {
        shutout: 0,
        oneToSix: 0,
        sevenToThirteen: 0,
        fourteenToTwenty: 0,
        twentyOneToTwentySeven: 0,
        twentyEightToThirtyFour: 0,
        thirtyFivePlus: 1,
      },
    });
    expect(calculateDstSeasonPoints(shutout)).toBe(10);
    expect(calculateDstSeasonPoints(blowoutLoss)).toBe(-4);
    expect(calculateDstSeasonPoints(shutout)).toBeGreaterThan(calculateDstSeasonPoints(blowoutLoss));
  });
});

describe("calculateKickerSeasonPoints", () => {
  it("sums PATs and field goals by distance bracket -- 2*1 + 1*3 + 1*4 + 1*5 = 14", () => {
    const stats = kickerStats({ patMade: 2, fgMade0to39: 1, fgMade40to49: 1, fgMade50Plus: 1 });
    expect(calculateKickerSeasonPoints(stats)).toBe(14);
  });

  it("a 50+ yard field goal is worth more than a sub-40 one", () => {
    const long = kickerStats({ fgMade50Plus: 1 });
    const short = kickerStats({ fgMade0to39: 1 });
    expect(calculateKickerSeasonPoints(long)).toBeGreaterThan(calculateKickerSeasonPoints(short));
  });
});

describe("calculateDstPointsPerGame", () => {
  it("returns null for an empty array (a relocated/renamed franchise with no history)", () => {
    expect(calculateDstPointsPerGame([])).toBeNull();
  });

  it("single season: points-per-game = season points / gamesPlayed", () => {
    const stats = dstStats({ sacks: 4, gamesPlayed: 2 }); // 4 pts / 2 games = 2 ppg
    expect(calculateDstPointsPerGame([stats])).toBe(2);
  });

  it("two seasons: recency-weighted blend, 0.7 most-recent + 0.3 older", () => {
    const recent = dstStats({ season: 2025, sacks: 10, gamesPlayed: 1 }); // 10 ppg
    const older = dstStats({ season: 2024, sacks: 5, gamesPlayed: 1 }); // 5 ppg
    // 0.7*10 + 0.3*5 = 7 + 1.5 = 8.5
    expect(calculateDstPointsPerGame([recent, older])).toBe(8.5);
  });
});

describe("calculateKickerPointsPerGame", () => {
  it("returns null for an empty array (a kicker with no games in the lookback window)", () => {
    expect(calculateKickerPointsPerGame([])).toBeNull();
  });

  it("single season: points-per-game = season points / gamesPlayed", () => {
    const stats = kickerStats({ patMade: 4, gamesPlayed: 2 }); // 4 pts / 2 games = 2 ppg
    expect(calculateKickerPointsPerGame([stats])).toBe(2);
  });

  it("two seasons: recency-weighted blend, 0.7 most-recent + 0.3 older", () => {
    const recent = kickerStats({ season: 2025, patMade: 10, gamesPlayed: 1 }); // 10 ppg
    const older = kickerStats({ season: 2024, patMade: 5, gamesPlayed: 1 }); // 5 ppg
    expect(calculateKickerPointsPerGame([recent, older])).toBe(8.5);
  });
});
