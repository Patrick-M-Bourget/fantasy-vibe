import { describe, expect, it } from "vitest";
import { bucketRoster } from "@/components/draft/RosterPanel";
import type { Player, RosterSlots } from "@/lib/types";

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
