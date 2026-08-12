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
  // Real bug: this fixture's DST has no dstSeasonStats, so it's ranked via
  // ADP-only fallback (same path rankings.ts uses for rookies) -- that score
  // isn't discounted for position the way a real VORP discounts skill
  // positions against a replacement baseline, so a decently-ranked DST/K can
  // out-rank a genuinely needed skill player in raw valueScore, even on
  // pick 1 when literally every slot including DST/K's own is technically
  // "open."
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

  it("does NOT fall back to DST/K at-need just because starting skill slots are full -- bench still has room", () => {
    // Fill QB/RB(x2)/WR(x2)/TE/FLEX -- every skill + flex slot in `config.rosterSlots`.
    // config.rosterSlots.BENCH is 6 and none of it is filled here -- real
    // strategy says draft bench depth before DST/K, not the moment starting
    // slots happen to be done. This is the actual bug a real draft surfaced:
    // bestAtNeed used to recommend DST/K here, many rounds before the
    // "final two rounds" real strategy calls for.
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

    // No starting-slot need is open (skill slots done, DST/K gated behind
    // bench) -- null correctly says "use Best Value for bench depth instead,"
    // not a mistaken DST/K suggestion.
    expect(result.bestAtNeed).toBeNull();
  });

  it("falls back to DST/K at-need once starting skill slots AND bench are both full", () => {
    const yourRosterIds = [
      player({ id: "qb-own", position: "QB" }),
      player({ id: "rb-own-1", position: "RB" }),
      player({ id: "rb-own-2", position: "RB" }),
      player({ id: "wr-own-1", position: "WR" }),
      player({ id: "wr-own-2", position: "WR" }),
      player({ id: "te-own", position: "TE" }),
      player({ id: "flex-own", position: "RB" }),
      // config.rosterSlots.BENCH is 6 -- fill it too, matching "wait until
      // literally the last picks of the draft."
      player({ id: "bench-own-1", position: "RB" }),
      player({ id: "bench-own-2", position: "RB" }),
      player({ id: "bench-own-3", position: "WR" }),
      player({ id: "bench-own-4", position: "WR" }),
      player({ id: "bench-own-5", position: "TE" }),
      player({ id: "bench-own-6", position: "QB" }),
    ];
    const allPlayers = [...players, ...yourRosterIds];
    const draftedIds = yourRosterIds.map((p) => p.id);

    const result = getRecommendations(allPlayers, draftedIds, draftedIds, config);

    expect(result.bestAtNeed?.id).toBe("dst-1"); // only remaining open needs are DST/K, and there's nothing better left to draft
  });

  it("once eligible, picks the DST with better real pointsPerGame over the one ADP ranks first", () => {
    // dst-better-adp is ranked first in the list (better valueScore/ADP) but
    // has a worse real pointsPerGame than dst-worse-adp -- DST/K don't get a
    // real VORP (see rankings.ts), so valueScore alone can't tell them apart
    // on quality; bestAtLowPriorityNeed uses pointsPerGame directly instead.
    const dstBetterAdp = player({
      id: "dst-better-adp",
      position: "DST",
      valueScore: 2,
      pointsPerGame: 4,
    });
    const dstWorseAdp = player({
      id: "dst-worse-adp",
      position: "DST",
      valueScore: 1,
      pointsPerGame: 9,
    });
    const rosterFull = [
      player({ id: "qb-own", position: "QB" }),
      player({ id: "rb-own-1", position: "RB" }),
      player({ id: "rb-own-2", position: "RB" }),
      player({ id: "wr-own-1", position: "WR" }),
      player({ id: "wr-own-2", position: "WR" }),
      player({ id: "te-own", position: "TE" }),
      player({ id: "flex-own", position: "RB" }),
      player({ id: "bench-own-1", position: "RB" }),
      player({ id: "bench-own-2", position: "RB" }),
      player({ id: "bench-own-3", position: "WR" }),
      player({ id: "bench-own-4", position: "WR" }),
      player({ id: "bench-own-5", position: "TE" }),
      player({ id: "bench-own-6", position: "QB" }),
    ];
    const allPlayers = [dstBetterAdp, dstWorseAdp, ...rosterFull];
    const draftedIds = rosterFull.map((p) => p.id);

    const result = getRecommendations(allPlayers, draftedIds, draftedIds, config);

    expect(result.bestAtNeed?.id).toBe("dst-worse-adp"); // better real production wins within the same position
  });

  it("still prefers DST over K when both are open, matching real strategy -- ADP decides POSITION order, stats only break ties WITHIN a position", () => {
    const dst = player({ id: "dst-1", position: "DST", valueScore: 1, pointsPerGame: 1 });
    // K has a much better real pointsPerGame than the DST, but that should
    // never flip DST-before-K -- that ordering comes from valueScore (ADP),
    // not from comparing pointsPerGame across positions.
    const k = player({ id: "k-1", position: "K", valueScore: 0.5, pointsPerGame: 20 });
    const rosterFull = [
      player({ id: "qb-own", position: "QB" }),
      player({ id: "rb-own-1", position: "RB" }),
      player({ id: "rb-own-2", position: "RB" }),
      player({ id: "wr-own-1", position: "WR" }),
      player({ id: "wr-own-2", position: "WR" }),
      player({ id: "te-own", position: "TE" }),
      player({ id: "flex-own", position: "RB" }),
      player({ id: "bench-own-1", position: "RB" }),
      player({ id: "bench-own-2", position: "RB" }),
      player({ id: "bench-own-3", position: "WR" }),
      player({ id: "bench-own-4", position: "WR" }),
      player({ id: "bench-own-5", position: "TE" }),
      player({ id: "bench-own-6", position: "QB" }),
    ];
    const allPlayers = [dst, k, ...rosterFull];
    const draftedIds = rosterFull.map((p) => p.id);

    const result = getRecommendations(allPlayers, draftedIds, draftedIds, config);

    expect(result.bestAtNeed?.id).toBe("dst-1");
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
