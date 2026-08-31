import { describe, expect, it } from "vitest";
import {
  blockedPositions,
  bucketRoster,
  projectedStartingLineupTotal,
  rankTeamsByProjectedPoints,
} from "@/components/draft/RosterPanel";
import type { DraftPick, Player, RosterSlots } from "@/lib/types";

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

const rosterSlots: RosterSlots = { QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1, DST: 1, K: 1, BENCH: 2 };

/**
 * bucketRoster is the one greedy roster-allocation algorithm reused by
 * RosterPanel, RecommendationPanel's need-check, and simulator.ts's
 * openRequiredSlots -- three consumers depend on its correctness, and a
 * subtle bug in exactly this class of "does the allocation respect a
 * structured capacity" logic already shipped once this session (see
 * .agent/memory/lessons.md's "aggregate size isn't the same as per-slot
 * fill" entry). It had no direct test of its own before this file --  only
 * indirect coverage through those three consumers, none of which exercise
 * bucketRoster's own edge cases (overflow order, non-FLEX-eligible overflow,
 * unknown ids) directly.
 */
describe("bucketRoster", () => {
  it("fills named slots directly, in draft order", () => {
    const players = [player({ id: "qb1", position: "QB" }), player({ id: "rb1", position: "RB" })];
    const buckets = bucketRoster(["qb1", "rb1"], players, rosterSlots);

    const qb = buckets.find((b) => b.key === "QB")!;
    const rb = buckets.find((b) => b.key === "RB")!;
    expect(qb).toMatchObject({ filled: 1, capacity: 1, players: [players[0]] });
    expect(rb).toMatchObject({ filled: 1, capacity: 2, players: [players[1]] });
  });

  it("overflows a FLEX-eligible position into FLEX once its named slot is full", () => {
    const players = [
      player({ id: "rb1", position: "RB" }),
      player({ id: "rb2", position: "RB" }),
      player({ id: "rb3", position: "RB" }),
    ];
    // RB capacity is 2 -- the third RB drafted has nowhere named left to go.
    const buckets = bucketRoster(["rb1", "rb2", "rb3"], players, rosterSlots);

    const rb = buckets.find((b) => b.key === "RB")!;
    const flex = buckets.find((b) => b.key === "FLEX")!;
    expect(rb.filled).toBe(2);
    expect(flex.players.map((p) => p.id)).toEqual(["rb3"]);
  });

  it("overflows straight to BENCH once both the named slot and FLEX are full", () => {
    const players = [
      player({ id: "rb1", position: "RB" }),
      player({ id: "rb2", position: "RB" }),
      player({ id: "rb3", position: "RB" }), // fills FLEX (capacity 1)
      player({ id: "rb4", position: "RB" }), // FLEX is now full too -> BENCH
    ];
    const buckets = bucketRoster(["rb1", "rb2", "rb3", "rb4"], players, rosterSlots);

    const bench = buckets.find((b) => b.key === "BENCH")!;
    expect(bench.players.map((p) => p.id)).toEqual(["rb4"]);
  });

  it("sends a non-FLEX-eligible position straight to BENCH once its named slot is full -- never borrows FLEX", () => {
    // QB isn't in FLEX_ELIGIBLE_POSITIONS -- a second QB has nowhere but BENCH,
    // even though FLEX itself still has room.
    const players = [player({ id: "qb1", position: "QB" }), player({ id: "qb2", position: "QB" })];
    const buckets = bucketRoster(["qb1", "qb2"], players, rosterSlots);

    const flex = buckets.find((b) => b.key === "FLEX")!;
    const bench = buckets.find((b) => b.key === "BENCH")!;
    expect(flex.filled).toBe(0);
    expect(bench.players.map((p) => p.id)).toEqual(["qb2"]);
  });

  it("lets BENCH exceed its configured capacity rather than dropping players -- still shown for visibility", () => {
    const players = [
      player({ id: "b1", position: "QB" }),
      player({ id: "b2", position: "QB" }),
      player({ id: "b3", position: "QB" }),
      player({ id: "b4", position: "QB" }), // BENCH capacity is 2 -- this is the 3rd bench player
    ];
    const buckets = bucketRoster(["b1", "b2", "b3", "b4"], players, rosterSlots);

    const bench = buckets.find((b) => b.key === "BENCH")!;
    expect(bench.filled).toBe(3); // capacity 2, but nobody gets silently dropped
    expect(bench.capacity).toBe(2);
  });

  it("skips a drafted id that isn't in the ranked player list, without crashing or miscounting", () => {
    const players = [player({ id: "rb1", position: "RB" })];
    const buckets = bucketRoster(["rb1", "stale-unknown-id"], players, rosterSlots);

    const rb = buckets.find((b) => b.key === "RB")!;
    const totalFilled = buckets.reduce((sum, b) => sum + b.filled, 0);
    expect(rb.filled).toBe(1);
    expect(totalFilled).toBe(1); // the unknown id contributed to no bucket at all
  });

  it("returns every configured slot, even ones with zero players drafted", () => {
    const buckets = bucketRoster([], [], rosterSlots);
    expect(buckets.map((b) => b.key)).toEqual([
      "QB",
      "RB",
      "WR",
      "TE",
      "FLEX",
      "DST",
      "K",
      "BENCH",
    ]);
    expect(buckets.every((b) => b.filled === 0)).toBe(true);
  });
});

/**
 * The hard-block gate: previously nothing prevented drafting more players to
 * a position/bench than the configured roster actually had room for --
 * bucketRoster only ever bucketed for display. blockedPositions is what
 * LiveDraftBoard/MockDraftSimulator now check before recording a pick.
 */
describe("blockedPositions", () => {
  it("blocks nothing on an empty roster", () => {
    expect(blockedPositions([], [], rosterSlots)).toEqual(new Set());
  });

  it("does NOT block a full named slot while bench still has room -- overflow can still land on bench", () => {
    const players = [player({ id: "qb1", position: "QB" })];
    expect(blockedPositions(["qb1"], players, rosterSlots).has("QB")).toBe(false);
  });

  it("does NOT block a FLEX-eligible position once its named slot is full, while FLEX still has room", () => {
    const players = [player({ id: "rb1", position: "RB" }), player({ id: "rb2", position: "RB" })];
    // RB named slot (capacity 2) is full, but FLEX (capacity 1) still has room.
    expect(blockedPositions(["rb1", "rb2"], players, rosterSlots).has("RB")).toBe(false);
  });

  it("blocks a FLEX-eligible position once its named slot, FLEX, AND bench are all full", () => {
    const players = [
      player({ id: "rb1", position: "RB" }),
      player({ id: "rb2", position: "RB" }), // fills RB (2/2)
      player({ id: "rb3", position: "RB" }), // fills FLEX (1/1)
      player({ id: "rb4", position: "RB" }),
      player({ id: "rb5", position: "RB" }), // overflow fills BENCH (2/2)
    ];
    const draftedIds = players.map((p) => p.id);
    expect(blockedPositions(draftedIds, players, rosterSlots).has("RB")).toBe(true);
  });

  it("blocks a non-FLEX-eligible position once its named slot AND bench are full -- never checks FLEX for it", () => {
    const players = [
      player({ id: "qb1", position: "QB" }), // fills QB (1/1)
      player({ id: "qb2", position: "QB" }), // QB isn't FLEX-eligible -- overflows straight to BENCH (1/2)
      player({ id: "qb3", position: "QB" }), // BENCH (2/2)
    ];
    const draftedIds = players.map((p) => p.id);
    const blocked = blockedPositions(draftedIds, players, rosterSlots);
    expect(blocked.has("QB")).toBe(true);
  });

  it("only blocks positions that are genuinely full -- an untouched position stays open", () => {
    const players = [
      player({ id: "qb1", position: "QB" }),
      player({ id: "qb2", position: "QB" }),
      player({ id: "qb3", position: "QB" }),
    ];
    const draftedIds = players.map((p) => p.id);
    const blocked = blockedPositions(draftedIds, players, rosterSlots);
    expect(blocked.has("QB")).toBe(true); // full, per the case above
    expect(blocked.has("RB")).toBe(false); // completely untouched
    expect(blocked.has("DST")).toBe(false);
  });
});

/**
 * Powers the "power ranking" feature (IMPLEMENTATION_PLAN.md): a team's best
 * possible STARTING lineup's total `projectedPoints`, deliberately NOT the
 * same draft-order greedy fill `bucketRoster` uses for display -- this has
 * to pick the actually-best assignment (highest projectedPoints per named
 * slot, best leftover into FLEX) regardless of draft order, or two teams
 * that drafted the exact same players in a different order could get
 * different totals, which would make "power" meaningless.
 */
describe("projectedStartingLineupTotal", () => {
  it("sums only the top-N players per named position, up to that slot's capacity", () => {
    const players = [
      player({ id: "rb1", position: "RB", projectedPoints: 200 }),
      player({ id: "rb2", position: "RB", projectedPoints: 150 }),
      player({ id: "rb3", position: "RB", projectedPoints: 100 }), // RB capacity is 2 -- competes for FLEX instead
    ];
    // RB(200) + RB(150) named, RB3(100) goes to the lone FLEX slot (nothing
    // else eligible drafted) -- total is all three, not just the named two.
    expect(projectedStartingLineupTotal(["rb1", "rb2", "rb3"], players, rosterSlots)).toBe(450);
  });

  it("fills FLEX with the single best remaining RB/WR/TE regardless of position, not just overflow from one position", () => {
    const players = [
      player({ id: "rb1", position: "RB", projectedPoints: 200 }),
      player({ id: "rb2", position: "RB", projectedPoints: 150 }),
      player({ id: "rb3", position: "RB", projectedPoints: 50 }), // weaker leftover RB
      player({ id: "wr1", position: "WR", projectedPoints: 180 }),
      player({ id: "wr2", position: "WR", projectedPoints: 120 }),
      player({ id: "wr3", position: "WR", projectedPoints: 90 }), // stronger leftover WR
    ];
    const ids = players.map((p) => p.id);
    // Named: RB(200+150)=350, WR(180+120)=300. Leftover pool for the 1 FLEX
    // slot: {rb3=50, wr3=90} -- must pick wr3 (90), not rb3, even though rb3
    // is a "leftover RB" -- FLEX is genuinely position-blind.
    expect(projectedStartingLineupTotal(ids, players, rosterSlots)).toBe(350 + 300 + 90);
  });

  it("only counts up to RB's named+FLEX capacity worth of RBs (3 total: 2 named + 1 FLEX) -- a 4th RB never counts, no matter how it compares to the others drafted", () => {
    const players = [
      player({ id: "rb1", position: "RB", projectedPoints: 300 }), // named RB
      player({ id: "rb2", position: "RB", projectedPoints: 250 }), // named RB
      player({ id: "rb3", position: "RB", projectedPoints: 200 }), // fills the 1 FLEX slot
      player({ id: "rb4", position: "RB", projectedPoints: 100 }), // nowhere left -- bench, must NOT count
    ];
    const ids = players.map((p) => p.id);
    expect(projectedStartingLineupTotal(ids, players, rosterSlots)).toBe(300 + 250 + 200);
  });

  it("promotes the best players into the available slots regardless of draft order -- a great player drafted last still starts over a weaker one drafted first", () => {
    const players = [
      player({ id: "rb1", position: "RB", projectedPoints: 100 }), // drafted first, weakest -- ends up benched
      player({ id: "rb2", position: "RB", projectedPoints: 250 }),
      player({ id: "rb3", position: "RB", projectedPoints: 200 }),
      player({ id: "rb4", position: "RB", projectedPoints: 999 }), // drafted last, but the best -- must start
    ];
    // Draft order is rb1, rb2, rb3, rb4 -- a draft-order-greedy fill (like
    // bucketRoster) would seat rb1/rb2 named and rb3 in FLEX, benching rb4
    // despite it being the best player on the roster. This function isn't
    // that -- it always seats the actual best available regardless of when
    // it was drafted.
    const ids = ["rb1", "rb2", "rb3", "rb4"];
    expect(projectedStartingLineupTotal(ids, players, rosterSlots)).toBe(999 + 250 + 200);
  });

  it("treats a null projectedPoints as 0 -- still occupies a slot if nothing better is available, contributes nothing", () => {
    const players = [player({ id: "rb1", position: "RB", projectedPoints: null })];
    expect(projectedStartingLineupTotal(["rb1"], players, rosterSlots)).toBe(0);
  });

  it("skips a drafted id that isn't in the players list, without crashing", () => {
    const players = [player({ id: "rb1", position: "RB", projectedPoints: 100 })];
    expect(projectedStartingLineupTotal(["rb1", "stale-unknown-id"], players, rosterSlots)).toBe(
      100,
    );
  });

  it("is 0 for a team with no picks at all", () => {
    expect(projectedStartingLineupTotal([], [], rosterSlots)).toBe(0);
  });
});

describe("rankTeamsByProjectedPoints", () => {
  const players = [
    player({ id: "p1", position: "RB", projectedPoints: 300 }),
    player({ id: "p2", position: "RB", projectedPoints: 200 }),
    player({ id: "p3", position: "RB", projectedPoints: 100 }),
  ];

  it("ranks teams descending by total, best team first", () => {
    const picks: DraftPick[] = [
      { pickNumber: 1, teamSlot: 1, playerId: "p3" }, // team 1: 100
      { pickNumber: 2, teamSlot: 2, playerId: "p1" }, // team 2: 300
      { pickNumber: 3, teamSlot: 3, playerId: "p2" }, // team 3: 200
    ];
    const ranked = rankTeamsByProjectedPoints(picks, players, rosterSlots, 3);
    expect(ranked.map((r) => r.teamSlot)).toEqual([2, 3, 1]);
    expect(ranked.map((r) => r.totalProjectedPoints)).toEqual([300, 200, 100]);
  });

  it("breaks a tie by team slot, ascending", () => {
    // Both teams draft nobody -- both total 0, tie broken by slot number.
    const ranked = rankTeamsByProjectedPoints([], players, rosterSlots, 2);
    expect(ranked.map((r) => r.teamSlot)).toEqual([1, 2]);
  });

  it("returns exactly one entry per team, even ones with zero picks", () => {
    const picks: DraftPick[] = [{ pickNumber: 1, teamSlot: 1, playerId: "p1" }];
    const ranked = rankTeamsByProjectedPoints(picks, players, rosterSlots, 4);
    expect(ranked).toHaveLength(4);
    expect(ranked.map((r) => r.teamSlot).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
  });
});
