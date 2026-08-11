import { describe, expect, it } from "vitest";
import { filterPlayers } from "@/components/draft/PlayerBoard";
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

describe("filterPlayers", () => {
  it("returns everyone when position is ALL and the query is empty", () => {
    expect(filterPlayers(roster, "ALL", "")).toEqual(roster);
  });

  it("filters by position alone", () => {
    expect(filterPlayers(roster, "TE", "")).toEqual([roster[2], roster[3]]);
  });

  it("filters by a case-insensitive name substring alone", () => {
    expect(filterPlayers(roster, "ALL", "pat")).toEqual([roster[0], roster[3]]);
    expect(filterPlayers(roster, "ALL", "PAT")).toEqual([roster[0], roster[3]]);
  });

  it("trims surrounding whitespace from the query", () => {
    expect(filterPlayers(roster, "ALL", "  mahomes  ")).toEqual([roster[0]]);
  });

  it("combines position and name filters with AND, not OR", () => {
    // "Pat" matches Mahomes (QB) and Freiermuth (TE) by name; restricting to
    // TE should drop Mahomes even though his name alone would match.
    expect(filterPlayers(roster, "TE", "pat")).toEqual([roster[3]]);
  });

  it("returns an empty array when nothing matches", () => {
    expect(filterPlayers(roster, "ALL", "nobody-with-this-name")).toEqual([]);
    expect(filterPlayers(roster, "K", "")).toEqual([]);
  });
});
