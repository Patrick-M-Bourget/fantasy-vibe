import { describe, expect, it } from "vitest";
import { calculatePointsPerGame, calculateSeasonPoints } from "@/lib/scoring";
import type { PlayerSeasonStats } from "@/lib/types";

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
  it("returns null for an empty seasonStats array (rookies, DST/K)", () => {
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
