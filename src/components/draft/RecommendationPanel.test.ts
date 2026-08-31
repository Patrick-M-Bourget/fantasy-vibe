import { describe, expect, it } from "vitest";
import { getRecommendations } from "@/components/draft/RecommendationPanel";
import { DEFAULT_RECOMMENDATION_SETTINGS } from "@/lib/types";
import type { DraftConfig, DraftPick, Player } from "@/lib/types";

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

describe("getRecommendations -- recommendation preferences (personal, human-only)", () => {
  // A full 13-player roster (every named/FLEX/bench slot filled) except DST
  // and K -- matches this file's existing "falls back to DST/K" fixture, so
  // both stay open needs to isolate each preference's effect on them.
  const rosterFullExceptDstK = [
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

  it("excludeQB removes QB from both bestValue and bestAtNeed, even when it's the objectively top pick", () => {
    const topQb = player({ id: "qb-1", name: "Top QB", position: "QB", valueScore: 10 });
    const goodRb = player({ id: "rb-1", name: "Good RB", position: "RB", valueScore: 5 });
    const players = [topQb, goodRb]; // QB ranked #1 overall AND a genuine open need (empty roster)

    const withoutPreferences = getRecommendations(players, [], [], config);
    expect(withoutPreferences.bestValue?.id).toBe("qb-1");
    expect(withoutPreferences.bestAtNeed?.id).toBe("qb-1");

    const withExclusion = getRecommendations(players, [], [], config, undefined, {
      ...DEFAULT_RECOMMENDATION_SETTINGS,
      excludeQB: true,
    });
    expect(withExclusion.bestValue?.id).toBe("rb-1");
    expect(withExclusion.bestAtNeed?.id).toBe("rb-1");
  });

  it("excludeDST removes DST from both bestValue and bestAtNeed, even once eligible (no slack left)", () => {
    const topDst = player({ id: "dst-1", name: "Top DST", position: "DST", valueScore: 5 });
    const k = player({ id: "k-1", position: "K", valueScore: 1 });
    const allPlayers = [topDst, k, ...rosterFullExceptDstK];
    const draftedIds = rosterFullExceptDstK.map((p) => p.id);
    // Once ANY preferences are given, K's own eligibility switches from
    // noSlackLeft to round-only (see the kickerMinRound tests below) -- a
    // turnContext at/past the default kickerMinRound (10) is what keeps K
    // eligible here too, isolating excludeDST as the only variable between
    // the two calls below rather than accidentally also gating K on a
    // missing round.
    const turnContext = { picks: [], currentPick: 109, yourTeamSlot: 1 }; // round 10

    const withoutPreferences = getRecommendations(allPlayers, draftedIds, draftedIds, config);
    expect(withoutPreferences.bestAtNeed?.id).toBe("dst-1"); // eligible -- no slack left, DST before K

    const withExclusion = getRecommendations(
      allPlayers,
      draftedIds,
      draftedIds,
      config,
      turnContext,
      { ...DEFAULT_RECOMMENDATION_SETTINGS, excludeDST: true },
    );
    expect(withExclusion.bestAtNeed?.id).toBe("k-1"); // DST excluded -- falls through to the other open low-priority need
    expect(withExclusion.bestValue?.id).not.toBe("dst-1");
  });

  it("kickerMinRound gates K purely on round number, ignoring bench state -- doesn't stack with noSlackLeft", () => {
    // Deliberately NOT rosterFullExceptDstK -- bench has real room left
    // (only named/FLEX slots filled), so noSlackLeft is false. If the round
    // gate stacked with it, K would never be eligible here regardless of round.
    const yourRosterIds = [
      player({ id: "qb-own", position: "QB" }),
      player({ id: "rb-own-1", position: "RB" }),
      player({ id: "rb-own-2", position: "RB" }),
      player({ id: "wr-own-1", position: "WR" }),
      player({ id: "wr-own-2", position: "WR" }),
      player({ id: "te-own", position: "TE" }),
      player({ id: "flex-own", position: "RB" }),
      player({ id: "dst-own", position: "DST" }), // DST slot filled -- isolate K specifically
    ];
    const k = player({ id: "k-1", position: "K" });
    const allPlayers = [k, ...yourRosterIds];
    const draftedIds = yourRosterIds.map((p) => p.id);
    const preferences = { ...DEFAULT_RECOMMENDATION_SETTINGS, kickerMinRound: 10 };

    // teamCount 12 (config) -- round 10 starts at pick 109.
    const beforeThreshold = getRecommendations(
      allPlayers,
      draftedIds,
      draftedIds,
      config,
      { picks: [], currentPick: 108, yourTeamSlot: 1 }, // round 9
      preferences,
    );
    expect(beforeThreshold.bestAtNeed).toBeNull();

    const atThreshold = getRecommendations(
      allPlayers,
      draftedIds,
      draftedIds,
      config,
      { picks: [], currentPick: 109, yourTeamSlot: 1 }, // round 10
      preferences,
    );
    expect(atThreshold.bestAtNeed?.id).toBe("k-1");
  });

  it("preferences given but no turnContext (e.g. Mock Draft's setup screen) leaves K ineligible rather than throwing", () => {
    const yourRosterIds = [
      player({ id: "qb-own", position: "QB" }),
      player({ id: "rb-own-1", position: "RB" }),
      player({ id: "rb-own-2", position: "RB" }),
      player({ id: "wr-own-1", position: "WR" }),
      player({ id: "wr-own-2", position: "WR" }),
      player({ id: "te-own", position: "TE" }),
      player({ id: "flex-own", position: "RB" }),
      player({ id: "dst-own", position: "DST" }),
    ];
    const k = player({ id: "k-1", position: "K" });
    const allPlayers = [k, ...yourRosterIds];
    const draftedIds = yourRosterIds.map((p) => p.id);

    const result = getRecommendations(
      allPlayers,
      draftedIds,
      draftedIds,
      config,
      undefined,
      { ...DEFAULT_RECOMMENDATION_SETTINGS, kickerMinRound: 10 },
    );
    expect(result.bestAtNeed).toBeNull();
  });

  it("bots (no preferences argument at all) are completely unaffected -- keep the original noSlackLeft-only K/DST behavior", () => {
    // Same shape as this file's own "falls back to DST/K at-need once ...
    // full" test above: bench genuinely full, so noSlackLeft is true and K
    // is eligible under the OLD rule -- even though config's own
    // recommendationSettings.kickerMinRound is still 10 (unmet at pick 1,
    // round 1) and excludeDST -- a bot call simply never looks at either,
    // since it never passes `preferences`.
    const topDst = player({ id: "dst-1", position: "DST" });
    const allPlayers = [topDst, ...rosterFullExceptDstK];
    const draftedIds = rosterFullExceptDstK.map((p) => p.id);
    const configWithStrictPreferences: DraftConfig = {
      ...config,
      recommendationSettings: { excludeQB: true, excludeDST: true, kickerMinRound: 10 },
    };

    // No 6th argument -- exactly how simulator.ts's bots call this.
    const result = getRecommendations(allPlayers, draftedIds, draftedIds, configWithStrictPreferences);

    expect(result.bestAtNeed?.id).toBe("dst-1");
  });
});

describe("getRecommendations -- cliff-aware bestAtNeed", () => {
  it("prioritizes a needed position at a real depth cliff over a needed position with a higher raw valueScore but smooth depth", () => {
    const players = [
      player({ id: "wr-1", position: "WR", valueScore: 12 }),
      player({ id: "wr-2", position: "WR", valueScore: 11 }),
      player({ id: "wr-3", position: "WR", valueScore: 10 }),
      player({ id: "wr-4", position: "WR", valueScore: 9 }),
      player({ id: "rb-1", position: "RB", valueScore: 8 }),
      player({ id: "rb-2", position: "RB", valueScore: 1 }),
      player({ id: "rb-3", position: "RB", valueScore: 0.9 }),
      player({ id: "rb-4", position: "RB", valueScore: 0.8 }),
    ];

    const result = getRecommendations(players, [], [], config);

    // Without cliff-awareness this would be wr-1 (higher raw valueScore,
    // first in sorted order among open needs) -- RB's steep gap right
    // behind rb-1 makes it the more urgent need despite the lower score.
    expect(result.bestAtNeed?.id).toBe("rb-1");
    expect(result.bestAtNeedFlags.isPositionCliff).toBe(true);
    expect(result.bestValue?.id).toBe("wr-1"); // unaffected -- still position-blind
    expect(result.bestValueFlags.isPositionCliff).toBe(false); // WR has smooth depth
  });

  it("falls back to plain valueScore order among needs when no open need is at a cliff", () => {
    const players = [
      player({ id: "wr-1", position: "WR", valueScore: 12 }),
      player({ id: "wr-2", position: "WR", valueScore: 11 }),
      player({ id: "wr-3", position: "WR", valueScore: 10 }),
      player({ id: "wr-4", position: "WR", valueScore: 9 }),
      player({ id: "rb-1", position: "RB", valueScore: 8 }),
      player({ id: "rb-2", position: "RB", valueScore: 7 }),
      player({ id: "rb-3", position: "RB", valueScore: 6 }),
      player({ id: "rb-4", position: "RB", valueScore: 5 }),
    ];

    const result = getRecommendations(players, [], [], config);

    expect(result.bestAtNeed?.id).toBe("wr-1"); // smooth depth everywhere -- plain valueScore order wins
  });
});

describe("getRecommendations -- turn-timing signals (turnContext)", () => {
  // teamCount 12 (config), yourTeamSlot 1, currentPick 1 -- round 2 reverses
  // (team 12, 11, ..., 1), so team 1's next turn is pick 24.
  it("flags wontSurviveToNextPick when a player's ADP is earlier than your next turn", () => {
    const wontSurvive = player({ id: "wont-survive", position: "WR", valueScore: 10, adpValue: 20 });
    const survives = player({ id: "survives", position: "RB", valueScore: 5, adpValue: 30 });
    const turnContext = { picks: [], currentPick: 1, yourTeamSlot: 1 };

    const result = getRecommendations([wontSurvive, survives], [], [], config, turnContext);

    expect(result.bestValue?.id).toBe("wont-survive");
    expect(result.bestValueFlags.wontSurviveToNextPick).toBe(true); // adp 20 < next pick 24
  });

  it("does not flag wontSurviveToNextPick when ADP is later than your next turn", () => {
    const survives = player({ id: "survives", position: "RB", valueScore: 5, adpValue: 30 });
    const turnContext = { picks: [], currentPick: 1, yourTeamSlot: 1 };

    const result = getRecommendations([survives], [], [], config, turnContext);

    expect(result.bestValueFlags.wontSurviveToNextPick).toBe(false); // adp 30 >= next pick 24
  });

  it("does not flag wontSurviveToNextPick when ADP is null -- nothing to compare", () => {
    const noAdp = player({ id: "no-adp", position: "RB", valueScore: 5, adpValue: null });
    const turnContext = { picks: [], currentPick: 1, yourTeamSlot: 1 };

    const result = getRecommendations([noAdp], [], [], config, turnContext);

    expect(result.bestValueFlags.wontSurviveToNextPick).toBe(false);
  });

  it("never flags wontSurviveToNextPick and never detects a run when turnContext is omitted (bots)", () => {
    const wontSurvive = player({ id: "wont-survive", position: "WR", valueScore: 10, adpValue: 20 });

    const result = getRecommendations([wontSurvive], [], [], config);

    expect(result.bestValueFlags.wontSurviveToNextPick).toBe(false);
    expect(result.positionalRun).toBeNull();
  });
});

describe("getRecommendations -- positional run detection", () => {
  it("flags a run when at least 3 of the last 6 picks share a position", () => {
    const picks: DraftPick[] = [
      { pickNumber: 1, teamSlot: 1, playerId: "p1" },
      { pickNumber: 2, teamSlot: 2, playerId: "p2" },
      { pickNumber: 3, teamSlot: 3, playerId: "p3" },
      { pickNumber: 4, teamSlot: 4, playerId: "p4" },
      { pickNumber: 5, teamSlot: 5, playerId: "p5" },
      { pickNumber: 6, teamSlot: 6, playerId: "p6" },
    ];
    const historicalPlayers = [
      player({ id: "p1", position: "QB" }),
      player({ id: "p2", position: "WR" }),
      player({ id: "p3", position: "RB" }),
      player({ id: "p4", position: "RB" }),
      player({ id: "p5", position: "RB" }),
      player({ id: "p6", position: "TE" }),
    ];
    const draftedIds = picks.map((p) => p.playerId);
    const turnContext = { picks, currentPick: 7, yourTeamSlot: 1 };

    const result = getRecommendations(historicalPlayers, draftedIds, [], config, turnContext);

    expect(result.positionalRun).toEqual({ position: "RB", count: 3, window: 6 });
  });

  it("only scans the last 6 picks -- an old run outside the window doesn't count", () => {
    const picks: DraftPick[] = [
      { pickNumber: 1, teamSlot: 1, playerId: "p1" }, // RB
      { pickNumber: 2, teamSlot: 2, playerId: "p2" }, // RB
      { pickNumber: 3, teamSlot: 3, playerId: "p3" }, // RB -- run happened here, 4+ picks ago
      { pickNumber: 4, teamSlot: 4, playerId: "p4" },
      { pickNumber: 5, teamSlot: 5, playerId: "p5" },
      { pickNumber: 6, teamSlot: 6, playerId: "p6" },
      { pickNumber: 7, teamSlot: 7, playerId: "p7" },
    ];
    const historicalPlayers = [
      player({ id: "p1", position: "RB" }),
      player({ id: "p2", position: "RB" }),
      player({ id: "p3", position: "RB" }),
      player({ id: "p4", position: "QB" }),
      player({ id: "p5", position: "WR" }),
      player({ id: "p6", position: "TE" }),
      player({ id: "p7", position: "K" }),
    ];
    const draftedIds = picks.map((p) => p.playerId);
    const turnContext = { picks, currentPick: 8, yourTeamSlot: 1 };

    const result = getRecommendations(historicalPlayers, draftedIds, [], config, turnContext);

    expect(result.positionalRun).toBeNull();
  });

  it("returns null when no position dominates the recent window", () => {
    const picks: DraftPick[] = [
      { pickNumber: 1, teamSlot: 1, playerId: "p1" },
      { pickNumber: 2, teamSlot: 2, playerId: "p2" },
      { pickNumber: 3, teamSlot: 3, playerId: "p3" },
    ];
    const historicalPlayers = [
      player({ id: "p1", position: "QB" }),
      player({ id: "p2", position: "WR" }),
      player({ id: "p3", position: "RB" }),
    ];
    const draftedIds = picks.map((p) => p.playerId);
    const turnContext = { picks, currentPick: 4, yourTeamSlot: 1 };

    const result = getRecommendations(historicalPlayers, draftedIds, [], config, turnContext);

    expect(result.positionalRun).toBeNull();
  });

  it("returns null before enough picks exist to call anything a run", () => {
    const picks: DraftPick[] = [
      { pickNumber: 1, teamSlot: 1, playerId: "p1" },
      { pickNumber: 2, teamSlot: 2, playerId: "p2" },
    ];
    const historicalPlayers = [
      player({ id: "p1", position: "RB" }),
      player({ id: "p2", position: "RB" }),
    ];
    const draftedIds = picks.map((p) => p.playerId);
    const turnContext = { picks, currentPick: 3, yourTeamSlot: 1 };

    const result = getRecommendations(historicalPlayers, draftedIds, [], config, turnContext);

    expect(result.positionalRun).toBeNull();
  });
});
