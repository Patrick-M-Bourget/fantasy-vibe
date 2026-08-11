import { describe, expect, it } from "vitest";
import { getRecommendations } from "@/components/draft/RecommendationPanel";
import type { DraftConfig, Player } from "@/lib/types";

function player(overrides: Partial<Player>): Player {
  return {
    id: overrides.id ?? "id",
    name: overrides.name ?? "Player Name",
    position: overrides.position ?? "RB",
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

const config: DraftConfig = {
  teamCount: 12,
  pickSlot: 1,
  scoringType: "ppr",
  rosterSlots: { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, DST: 1, K: 1, BENCH: 6 },
};

describe("getRecommendations -- bestAtNeed position priority", () => {
  // Real bug: DST/K have no VORP (rankings.ts falls back to 100% ADP z-score
  // for them), which isn't discounted for position the way VORP discounts
  // skill positions -- so a decently-ranked DST/K can out-rank a genuinely
  // needed skill player in raw valueScore, even on pick 1 when literally
  // every slot including DST/K's own is technically "open."
  const topDst = player({ id: "dst-1", name: "Top DST", position: "DST" });
  const goodRb = player({ id: "rb-1", name: "Good RB", position: "RB" });
  const goodWr = player({ id: "wr-1", name: "Good WR", position: "WR" });
  // Ranked ABOVE the RB/WR -- simulates the exact scenario that was broken:
  // DST is the highest-valueScore player overall (would win bestValue), but
  // should never win bestAtNeed while a skill need is still open.
  const players = [topDst, goodRb, goodWr];

  it("never recommends DST/K at-need while any skill-position starting slot is open, even if DST/K outranks it", () => {
    const result = getRecommendations(players, [], [], config);

    expect(result.bestValue?.id).toBe("dst-1"); // unaffected -- still just the top-ranked available player
    expect(result.bestAtNeed?.id).toBe("rb-1"); // the top-ranked SKILL need, not the higher-ranked DST
  });

  it("falls back to DST/K at-need once every skill-position starting slot is filled", () => {
    // Fill QB/RB(x2)/WR(x2)/TE/FLEX -- every skill + flex slot in `config.rosterSlots`.
    const yourRosterIds = [
      player({ id: "qb-own", position: "QB" }),
      player({ id: "rb-own-1", position: "RB" }),
      player({ id: "rb-own-2", position: "RB" }),
      player({ id: "wr-own-1", position: "WR" }),
      player({ id: "wr-own-2", position: "WR" }),
      player({ id: "te-own", position: "TE" }),
      player({ id: "flex-own", position: "RB" }), // 3rd RB -- fills FLEX
    ];
    const allPlayers = [...players, ...yourRosterIds];
    const draftedIds = yourRosterIds.map((p) => p.id);

    const result = getRecommendations(allPlayers, draftedIds, draftedIds, config);

    expect(result.bestAtNeed?.id).toBe("dst-1"); // only remaining open needs are DST/K
  });

  it("bestAtNeed is null when nothing available matches any open need (skill or low-priority)", () => {
    const kOnly = [player({ id: "k-1", position: "K" })];
    // No skill needs open (roster full there), and the only available player is a K,
    // but K's own slot is already filled too -- nothing left to recommend.
    const yourRosterIds = [
      player({ id: "qb-own", position: "QB" }),
      player({ id: "rb-own-1", position: "RB" }),
      player({ id: "rb-own-2", position: "RB" }),
      player({ id: "wr-own-1", position: "WR" }),
      player({ id: "wr-own-2", position: "WR" }),
      player({ id: "te-own", position: "TE" }),
      player({ id: "flex-own", position: "RB" }),
      player({ id: "dst-own", position: "DST" }),
      player({ id: "k-own", position: "K" }),
    ];
    const allPlayers = [...kOnly, ...yourRosterIds];
    const draftedIds = yourRosterIds.map((p) => p.id);

    const result = getRecommendations(allPlayers, draftedIds, draftedIds, config);

    expect(result.bestAtNeed).toBeNull();
  });
});
