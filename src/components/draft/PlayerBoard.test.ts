import { describe, expect, it } from "vitest";
import { filterPlayers, highlightLabelFor, sortPlayers } from "@/components/draft/PlayerBoard";
import type { Recommendations } from "@/components/draft/RecommendationPanel";
import type { Player } from "@/lib/types";

function player(overrides: Partial<Player>): Player {
  return {
    id: "id",
    name: "Player Name",
    position: "RB",
    team: "KC",
    byeWeek: null,
    injuryStatus: null,
    adpRank: null,
    adpValue: null,
    pointsPerGame: null,
    projectedPoints: null,
    vorp: null,
    valueScore: 0,
    tier: 1,
    ...overrides,
  };
}

const roster: Player[] = [
  player({ id: "1", name: "Patrick Mahomes", position: "QB" }),
  player({ id: "2", name: "Christian McCaffrey", position: "RB" }),
  player({ id: "3", name: "Travis Kelce", position: "TE" }),
  player({ id: "4", name: "Pat Freiermuth", position: "TE" }),
];

const noRatings: Record<string, number> = {};

describe("filterPlayers", () => {
  it("returns everyone when position is ALL and the query is empty", () => {
    expect(filterPlayers(roster, "ALL", "", noRatings)).toEqual(roster);
  });

  it("filters by position alone", () => {
    expect(filterPlayers(roster, "TE", "", noRatings)).toEqual([roster[2], roster[3]]);
  });

  it("filters by a case-insensitive name substring alone", () => {
    expect(filterPlayers(roster, "ALL", "pat", noRatings)).toEqual([roster[0], roster[3]]);
    expect(filterPlayers(roster, "ALL", "PAT", noRatings)).toEqual([roster[0], roster[3]]);
  });

  it("trims surrounding whitespace from the query", () => {
    expect(filterPlayers(roster, "ALL", "  mahomes  ", noRatings)).toEqual([roster[0]]);
  });

  it("combines position and name filters with AND, not OR", () => {
    // "Pat" matches Mahomes (QB) and Freiermuth (TE) by name; restricting to
    // TE should drop Mahomes even though his name alone would match.
    expect(filterPlayers(roster, "TE", "pat", noRatings)).toEqual([roster[3]]);
  });

  it("returns an empty array when nothing matches", () => {
    expect(filterPlayers(roster, "ALL", "nobody-with-this-name", noRatings)).toEqual([]);
    expect(filterPlayers(roster, "K", "", noRatings)).toEqual([]);
  });

  describe("the STARRED tab", () => {
    // roster[1] (Christian McCaffrey, RB) and roster[3] (Pat Freiermuth, TE)
    // are rated; the other two are unrated (absent from the map entirely).
    const someRated: Record<string, number> = { "2": 4, "4": 1 };

    it("shows only players with any rating (1-4), regardless of position", () => {
      expect(filterPlayers(roster, "STARRED", "", someRated)).toEqual([roster[1], roster[3]]);
    });

    it("returns everyone when position is ALL and no one is rated -- STARRED is a separate tab, not the default", () => {
      expect(filterPlayers(roster, "ALL", "", someRated)).toEqual(roster);
    });

    it("is empty when nothing is rated", () => {
      expect(filterPlayers(roster, "STARRED", "", noRatings)).toEqual([]);
    });

    it("still combines with the name search (AND, not OR)", () => {
      expect(filterPlayers(roster, "STARRED", "kelce", someRated)).toEqual([]);
      expect(filterPlayers(roster, "STARRED", "freiermuth", someRated)).toEqual([roster[3]]);
    });

    it("a rating of exactly 0 in the map counts as unrated, same as being absent entirely", () => {
      expect(filterPlayers(roster, "STARRED", "", { "1": 0, ...someRated })).toEqual([
        roster[1],
        roster[3],
      ]);
    });
  });
});

describe("highlightLabelFor", () => {
  const noFlags = { isPositionCliff: false, wontSurviveToNextPick: false };
  const bestValue = roster[0];
  const bestAtNeed = roster[1];
  const recommendations: Recommendations = {
    bestValue,
    bestValueFlags: noFlags,
    bestAtNeed,
    bestAtNeedFlags: noFlags,
    positionalRun: null,
  };

  it("returns null when recommendations is undefined (Cheat Sheet)", () => {
    expect(highlightLabelFor(bestValue.id, undefined)).toBeNull();
  });

  it("labels the best-value player", () => {
    expect(highlightLabelFor(bestValue.id, recommendations)).toBe("Best value");
  });

  it("labels the best-at-need player", () => {
    expect(highlightLabelFor(bestAtNeed.id, recommendations)).toBe("Best at need");
  });

  it("combines both labels when the same player is both recommendations", () => {
    const both: Recommendations = { ...recommendations, bestAtNeed: bestValue };
    expect(highlightLabelFor(bestValue.id, both)).toBe("Best value & need");
  });

  it("returns null for a player that's neither recommendation", () => {
    expect(highlightLabelFor(roster[2].id, recommendations)).toBeNull();
  });

  it("returns null when a recommendation is null (e.g. no open need)", () => {
    const noNeed: Recommendations = { ...recommendations, bestAtNeed: null };
    expect(highlightLabelFor(bestValue.id, noNeed)).toBe("Best value");
    expect(highlightLabelFor(roster[2].id, noNeed)).toBeNull();
  });
});

describe("sortPlayers", () => {
  const withStats: Player[] = [
    player({
      id: "a",
      name: "Zeke",
      position: "RB",
      team: "DAL",
      pointsPerGame: 12,
      projectedPoints: 180,
      adpValue: 8,
      byeWeek: 10,
    }),
    player({
      id: "b",
      name: "Amari",
      position: "WR",
      team: "KC",
      pointsPerGame: 18,
      projectedPoints: 260,
      adpValue: 3,
      byeWeek: 5,
    }),
    // No PPG/PROJ/ADP/BYE -- a rookie/DST/K-shaped fallback row (rankings.ts's ADP-only case).
    player({
      id: "c",
      name: "Mystery",
      position: "QB",
      team: "BUF",
      pointsPerGame: null,
      projectedPoints: null,
      adpValue: null,
      byeWeek: null,
    }),
  ];

  it("sorts numeric columns (PPG) with the requested direction", () => {
    expect(sortPlayers(withStats, "PPG", "desc").map((p) => p.id)).toEqual(["b", "a", "c"]);
    expect(sortPlayers(withStats, "PPG", "asc").map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("sorts PROJ with the requested direction", () => {
    expect(sortPlayers(withStats, "PROJ", "desc").map((p) => p.id)).toEqual(["b", "a", "c"]);
    expect(sortPlayers(withStats, "PROJ", "asc").map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("keeps nulls last regardless of direction -- an unknown value is never best or worst", () => {
    // "c" has null PPG/PROJ/ADP/BYE -- must land last in BOTH directions, not
    // first in one of them the way a naive `sign * (a - b)` would put it.
    expect(sortPlayers(withStats, "PPG", "desc").at(-1)?.id).toBe("c");
    expect(sortPlayers(withStats, "PPG", "asc").at(-1)?.id).toBe("c");
    expect(sortPlayers(withStats, "PROJ", "desc").at(-1)?.id).toBe("c");
    expect(sortPlayers(withStats, "ADP", "asc").at(-1)?.id).toBe("c");
    expect(sortPlayers(withStats, "BYE", "desc").at(-1)?.id).toBe("c");
  });

  it("sorts string columns (PLAYER/POS/TEAM) alphabetically", () => {
    expect(sortPlayers(withStats, "PLAYER", "asc").map((p) => p.id)).toEqual(["b", "c", "a"]); // Amari, Mystery, Zeke
    expect(sortPlayers(withStats, "TEAM", "asc").map((p) => p.id)).toEqual(["c", "a", "b"]); // BUF, DAL, KC
  });

  it("does not mutate the input array", () => {
    const original = [...withStats];
    sortPlayers(withStats, "PPG", "asc");
    expect(withStats).toEqual(original);
  });
});
