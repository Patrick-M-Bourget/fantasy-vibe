import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_DRAFT_CONFIG,
  getDraftConfig,
  hasSavedDraftConfig,
  setDraftConfig,
  useDraftConfig,
} from "@/lib/draftConfig";
import { DEFAULT_RECOMMENDATION_SETTINGS, DEFAULT_ROSTER_SLOTS } from "@/lib/types";
import type { DraftConfig } from "@/lib/types";

const DRAFT_CONFIG_KEY = "draftConfig";

beforeEach(() => {
  localStorage.clear();
});

describe("DEFAULT_DRAFT_CONFIG", () => {
  it("defaults rounds to the default roster's own total, matching the pre-`rounds` behavior", () => {
    expect(DEFAULT_DRAFT_CONFIG.rounds).toBe(15); // 1+2+2+1+1+1+1+6
  });
});

describe("getDraftConfig -- defaults and malformed-data recovery", () => {
  it("returns the default config when nothing is stored", () => {
    expect(getDraftConfig()).toEqual(DEFAULT_DRAFT_CONFIG);
  });

  it("falls back to the default config when the stored value isn't valid JSON", () => {
    localStorage.setItem(DRAFT_CONFIG_KEY, "{not valid json");
    expect(getDraftConfig()).toEqual(DEFAULT_DRAFT_CONFIG);
  });

  it("fills in individually missing top-level fields from the default, keeping the rest", () => {
    localStorage.setItem(DRAFT_CONFIG_KEY, JSON.stringify({ teamCount: 8 }));
    expect(getDraftConfig()).toEqual({ ...DEFAULT_DRAFT_CONFIG, teamCount: 8 });
  });

  it("merges a partial rosterSlots with the default roster, not discarding the whole thing", () => {
    localStorage.setItem(DRAFT_CONFIG_KEY, JSON.stringify({ rosterSlots: { QB: 2 } }));
    expect(getDraftConfig().rosterSlots).toEqual({ ...DEFAULT_ROSTER_SLOTS, QB: 2 });
  });

  it("falls back to the full default roster when rosterSlots is missing entirely", () => {
    localStorage.setItem(DRAFT_CONFIG_KEY, JSON.stringify({ teamCount: 10 }));
    expect(getDraftConfig().rosterSlots).toEqual(DEFAULT_ROSTER_SLOTS);
  });

  it("falls back to the full default roster when rosterSlots is null, not an object", () => {
    localStorage.setItem(DRAFT_CONFIG_KEY, JSON.stringify({ rosterSlots: null }));
    expect(getDraftConfig().rosterSlots).toEqual(DEFAULT_ROSTER_SLOTS);
  });

  it("falls back to the default rounds when rounds is missing", () => {
    localStorage.setItem(DRAFT_CONFIG_KEY, JSON.stringify({ teamCount: 10 }));
    expect(getDraftConfig().rounds).toBe(DEFAULT_DRAFT_CONFIG.rounds);
  });

  it("merges partial recommendationSettings with the defaults, not discarding the whole thing", () => {
    localStorage.setItem(DRAFT_CONFIG_KEY, JSON.stringify({ recommendationSettings: { excludeQB: true } }));
    expect(getDraftConfig().recommendationSettings).toEqual({
      ...DEFAULT_RECOMMENDATION_SETTINGS,
      excludeQB: true,
    });
  });

  it("falls back to the full default recommendationSettings when missing entirely", () => {
    localStorage.setItem(DRAFT_CONFIG_KEY, JSON.stringify({ teamCount: 10 }));
    expect(getDraftConfig().recommendationSettings).toEqual(DEFAULT_RECOMMENDATION_SETTINGS);
  });

  it("preserves a fully custom config exactly, including a rounds value independent of rosterSlots' own total", () => {
    const custom: DraftConfig = {
      teamCount: 10,
      pickSlot: 7,
      scoringType: "half-ppr",
      rosterSlots: { QB: 2, RB: 2, WR: 3, TE: 1, FLEX: 0, DST: 1, K: 1, BENCH: 5 }, // sums to 15
      rounds: 20, // deliberately not 15 -- rounds is its own number, not derived
      recommendationSettings: { excludeQB: true, excludeDST: false, kickerMinRound: 12 },
    };
    setDraftConfig(custom);
    expect(getDraftConfig()).toEqual(custom);
  });
});

describe("hasSavedDraftConfig", () => {
  it("is false until setDraftConfig has been called at least once", () => {
    expect(hasSavedDraftConfig()).toBe(false);
    setDraftConfig(DEFAULT_DRAFT_CONFIG);
    expect(hasSavedDraftConfig()).toBe(true);
  });
});

describe("useDraftConfig", () => {
  it("reads the persisted config on mount", () => {
    setDraftConfig({ ...DEFAULT_DRAFT_CONFIG, teamCount: 14 });
    const { result } = renderHook(() => useDraftConfig());
    expect(result.current[0].teamCount).toBe(14);
  });

  it("updating persists immediately, so a fresh read sees it", () => {
    const { result } = renderHook(() => useDraftConfig());
    act(() => {
      result.current[1]({ ...DEFAULT_DRAFT_CONFIG, pickSlot: 6 });
    });
    expect(result.current[0].pickSlot).toBe(6);
    expect(getDraftConfig().pickSlot).toBe(6);
  });
});
