import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_DRAFT_CONFIG,
  getDraftConfig,
  hasSavedDraftConfig,
  setDraftConfig,
  useDraftConfig,
} from "@/lib/draftConfig";
import { DEFAULT_ROSTER_SLOTS } from "@/lib/types";
import type { DraftConfig } from "@/lib/types";

const DRAFT_CONFIG_KEY = "draftConfig";

beforeEach(() => {
  localStorage.clear();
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

  it("preserves a fully custom config exactly", () => {
    const custom: DraftConfig = {
      teamCount: 10,
      pickSlot: 7,
      scoringType: "half-ppr",
      rosterSlots: { QB: 2, RB: 2, WR: 3, TE: 1, FLEX: 0, DST: 1, K: 1, BENCH: 5 },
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
