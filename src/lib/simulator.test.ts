import { describe, expect, it } from "vitest";
import { chooseBotPick, pickCandidates, simulateBotPick } from "@/lib/simulator";
import { DEFAULT_RECOMMENDATION_SETTINGS } from "@/lib/types";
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
    projectedPoints: null,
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
  rounds: 15,
  recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
};

describe("pickCandidates", () => {
  // Ranked best-to-worst, matching rankings.ts's output contract.
  const topRb = player({ id: "rb-1", name: "Top RB", position: "RB" });
  const topWr = player({ id: "wr-1", name: "Top WR", position: "WR" });
  const thirdBest = player({ id: "rb-2", name: "Third Best", position: "RB" });
  const fourthBest = player({ id: "wr-2", name: "Fourth Best", position: "WR" });
  const fifthBest = player({ id: "te-1", name: "Fifth Best", position: "TE" });
  // Three more TEs, all tied at valueScore 0 like everyone else in this
  // fixture, purely so TE has a normal-sized pool -- with only te-1 alone,
  // RecommendationPanel's isPositionCliff would (correctly) flag TE as a
  // depth cliff ("only one left") and override bestAtNeed's raw-valueScore
  // ordering, which isn't what this test is about at all.
  const players = [
    topRb,
    topWr,
    thirdBest,
    fourthBest,
    fifthBest,
    player({ id: "te-2", position: "TE" }),
    player({ id: "te-3", position: "TE" }),
    player({ id: "te-4", position: "TE" }),
  ];

  it("leads with bestAtNeed, then bestValue, then pads with next-best-available, capped at 4", () => {
    // Empty roster: every skill position is a need, so bestAtNeed === bestValue === topRb (index 0).
    // Padding should then pull the next 3 distinct players in ranked order.
    const candidates = pickCandidates(players, [], [], config);
    expect(candidates.map((p) => p.id)).toEqual(["rb-1", "wr-1", "rb-2", "wr-2"]);
  });

  it("never duplicates a player who is both bestAtNeed and bestValue", () => {
    const candidates = pickCandidates(players, [], [], config);
    const ids = candidates.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("respects the roster-need priority fix from RecommendationPanel -- DST/K never lead while a skill need is open", () => {
    const topDst = player({ id: "dst-1", name: "Top DST", position: "DST" });
    const rankedWithDst = [topDst, topRb, topWr]; // DST ranked #1 overall, exactly the bug scenario
    const candidates = pickCandidates(rankedWithDst, [], [], config);
    // bestAtNeed should be the RB (a real open skill need), not the DST.
    expect(candidates[0].id).toBe("rb-1");
  });

  it("returns fewer than 4 when the available pool is smaller than 4", () => {
    const candidates = pickCandidates([topRb, topWr], [], [], config);
    expect(candidates).toHaveLength(2);
  });

  it("returns an empty array when everyone is already drafted", () => {
    const draftedIds = players.map((p) => p.id);
    expect(pickCandidates(players, draftedIds, [], config)).toEqual([]);
  });

  // Regression test for a real bug found via an end-to-end mock-draft stress
  // test (simulating full 8/12/14-team drafts against real ranked data):
  // bots reliably finished the draft with an EMPTY DST or K slot, because
  // `bestValue`/the padding candidates are always position-blind (there are
  // hundreds of undrafted skill players at any point, so those slots are
  // essentially never DST/K) -- the 60% combined weight on those three
  // non-`bestAtNeed` candidates meant a bot could gamble away its very last
  // pick on a redundant skill player with zero rounds left to recover.
  it("once a bot has no picks left to spare, forces the single genuinely-needed pick -- no luxury candidates", () => {
    const tightConfig: DraftConfig = {
      teamCount: 12,
      pickSlot: 1,
      scoringType: "ppr",
      rosterSlots: { QB: 1, RB: 1, WR: 1, TE: 1, FLEX: 0, DST: 1, K: 1, BENCH: 0 },
      rounds: 6, // matches rosterSlots' own total here -- see the rounds-vs-rosterSlots test below for the case where they diverge
      recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
    };
    // A top-ranked skill player still sits at the head of the ranked list --
    // exactly the scenario that used to let a bot ignore its last real need
    // in favor of "best value available."
    const topSkillPlayer = player({ id: "skill-1", name: "Top Skill Player", position: "WR" });
    const theOnlyDst = player({ id: "dst-1", name: "The Only DST", position: "DST" });
    const pool = [topSkillPlayer, theOnlyDst];

    // This bot has already filled every slot except DST (QB/RB/WR/TE/K all
    // done) -- exactly one pick left, and exactly one required slot open.
    const almostFullRoster = ["qb-done", "rb-done", "wr-done", "te-done", "k-done"];
    const rosterPlayers = [
      player({ id: "qb-done", position: "QB" }),
      player({ id: "rb-done", position: "RB" }),
      player({ id: "wr-done", position: "WR" }),
      player({ id: "te-done", position: "TE" }),
      player({ id: "k-done", position: "K" }),
      ...pool,
    ];

    // In real usage `botRosterIds` is always a subset of the globally-drafted
    // set -- mirror that here rather than leaving already-rostered players
    // showing as still available.
    const candidates = pickCandidates(
      rosterPlayers,
      almostFullRoster,
      almostFullRoster,
      tightConfig,
    );
    expect(candidates.map((p) => p.id)).toEqual(["dst-1"]);
  });

  // Regression test for the rounds/rosterSlots split: "picks left to spare"
  // must come from config.rounds (the draft's actual round count), not
  // rosterSlots' own total. Same shape as the test above, but rosterSlots
  // is deliberately roomier (sums to 10, room for 4 bench spots) than
  // rounds (6) -- an abbreviated draft that will never reach that bench
  // capacity. If this bot's "picks left to spare" were still computed from
  // rosterSlots' total (10 - 5 drafted = 5 remaining), the hard rule
  // wouldn't fire (5 > 1 required) and a redundant skill player could sneak
  // into what's actually this bot's last pick.
  it("bases 'no slack left' on config.rounds, not rosterSlots' total, when the two diverge", () => {
    const roomyRosterTightRounds: DraftConfig = {
      teamCount: 12,
      pickSlot: 1,
      scoringType: "ppr",
      rosterSlots: { QB: 1, RB: 1, WR: 1, TE: 1, FLEX: 0, DST: 1, K: 1, BENCH: 4 }, // sums to 10
      rounds: 6, // but this draft only runs 6 rounds
      recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
    };
    const topSkillPlayer = player({ id: "skill-1", name: "Top Skill Player", position: "WR" });
    const theOnlyDst = player({ id: "dst-1", name: "The Only DST", position: "DST" });
    const pool = [topSkillPlayer, theOnlyDst];

    // 5 picks in, 1 round left (rounds: 6) -- but rosterSlots would allow up
    // to 5 more (bench isn't full yet).
    const almostFullRoster = ["qb-done", "rb-done", "wr-done", "te-done", "k-done"];
    const rosterPlayers = [
      player({ id: "qb-done", position: "QB" }),
      player({ id: "rb-done", position: "RB" }),
      player({ id: "wr-done", position: "WR" }),
      player({ id: "te-done", position: "TE" }),
      player({ id: "k-done", position: "K" }),
      ...pool,
    ];

    const candidates = pickCandidates(
      rosterPlayers,
      almostFullRoster,
      almostFullRoster,
      roomyRosterTightRounds,
    );
    expect(candidates.map((p) => p.id)).toEqual(["dst-1"]);
  });
});

describe("chooseBotPick", () => {
  const candidates = [
    player({ id: "a" }),
    player({ id: "b" }),
    player({ id: "c" }),
    player({ id: "d" }),
  ];

  it("picks candidate[0] when the random roll lands in its weight band", () => {
    expect(chooseBotPick(candidates, () => 0).id).toBe("a");
    expect(chooseBotPick(candidates, () => 0.39).id).toBe("a");
  });

  it("picks candidate[1] when the roll lands just past the first weight band", () => {
    expect(chooseBotPick(candidates, () => 0.41).id).toBe("b");
  });

  it("picks the last candidate when the roll is just under 1", () => {
    expect(chooseBotPick(candidates, () => 0.9999).id).toBe("d");
  });

  it("re-normalizes weights for a short candidate list instead of always picking index 0", () => {
    const two = [player({ id: "a" }), player({ id: "b" })];
    // Weights for 2 candidates are [0.4, 0.3], summing to 0.7 -- a roll of
    // 0.5 * 0.7 = 0.35 should land past candidate[0]'s 0.4 share... but since
    // roll is `random() * totalWeight`, random()=0.9 -> roll = 0.63, which
    // exceeds weight[0]=0.4, landing on candidate[1]. This is the case a
    // naive un-renormalized implementation would get wrong.
    expect(chooseBotPick(two, () => 0.9).id).toBe("b");
  });

  it("throws on an empty candidate list rather than silently returning undefined", () => {
    expect(() => chooseBotPick([], () => 0)).toThrow();
  });

  it("over many rolls, produces a roughly-weighted distribution (not uniform, not deterministic)", () => {
    const counts: Record<string, number> = { a: 0, b: 0, c: 0, d: 0 };
    let seed = 1;
    const random = () => {
      // Simple deterministic PRNG (mulberry32-ish) -- reproducible, but
      // exercises a real spread of [0,1) values rather than a fixed roll.
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const trials = 10000;
    for (let i = 0; i < trials; i++) {
      counts[chooseBotPick(candidates, random).id]++;
    }
    // Expect roughly 40/30/20/10% +/- a generous tolerance -- this is a
    // sanity check on the shape of the distribution, not an exact match.
    expect(counts.a / trials).toBeGreaterThan(0.32);
    expect(counts.a / trials).toBeLessThan(0.48);
    expect(counts.d / trials).toBeGreaterThan(0.05);
    expect(counts.d / trials).toBeLessThan(0.16);
    expect(counts.a).toBeGreaterThan(counts.b);
    expect(counts.b).toBeGreaterThan(counts.c);
    expect(counts.c).toBeGreaterThan(counts.d);
  });
});

describe("simulateBotPick", () => {
  const players = [player({ id: "rb-1", position: "RB" }), player({ id: "wr-1", position: "WR" })];

  it("returns a player from the candidate pool", () => {
    const pick = simulateBotPick(players, [], [], config, () => 0);
    expect(pick?.id).toBe("rb-1");
  });

  it("returns null when there is nobody left to draft", () => {
    const draftedIds = players.map((p) => p.id);
    expect(simulateBotPick(players, draftedIds, [], config)).toBeNull();
  });
});
