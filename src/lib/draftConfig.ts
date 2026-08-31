import { useCallback, useState } from "react";
import type { DraftConfig, RecommendationSettings, RosterSlots } from "@/lib/types";
import { DEFAULT_RECOMMENDATION_SETTINGS, DEFAULT_ROSTER_SLOTS } from "@/lib/types";
import { totalRosterSize } from "@/lib/mockDraftState";

/**
 * `DraftConfig` persistence. Not called out with an explicit localStorage key
 * in IMPLEMENTATION_PLAN.md, but every other piece of app state persists --
 * a Config screen that forgets your settings on refresh would be useless.
 */
const DRAFT_CONFIG_KEY = "draftConfig";

export const DEFAULT_DRAFT_CONFIG: DraftConfig = {
  teamCount: 12,
  pickSlot: 1,
  scoringType: "ppr",
  rosterSlots: DEFAULT_ROSTER_SLOTS,
  // Derived from the default roster, not hardcoded -- matches the
  // pre-`rounds` behavior (draft ended once rosters were full) until a user
  // deliberately sets their own round count.
  rounds: totalRosterSize(DEFAULT_ROSTER_SLOTS),
  recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
};

function isRosterSlots(value: unknown): value is Partial<RosterSlots> {
  return typeof value === "object" && value !== null;
}

function isRecommendationSettings(value: unknown): value is Partial<RecommendationSettings> {
  return typeof value === "object" && value !== null;
}

/** Reads the persisted `DraftConfig`, falling back to defaults for anything missing or malformed. */
export function getDraftConfig(): DraftConfig {
  let raw: string | null;
  try {
    raw = localStorage.getItem(DRAFT_CONFIG_KEY);
  } catch {
    return DEFAULT_DRAFT_CONFIG;
  }
  if (!raw) return DEFAULT_DRAFT_CONFIG;
  try {
    const parsed = JSON.parse(raw) as Partial<DraftConfig>;
    const rosterSlots = isRosterSlots(parsed.rosterSlots)
      ? { ...DEFAULT_ROSTER_SLOTS, ...parsed.rosterSlots }
      : DEFAULT_ROSTER_SLOTS;
    const recommendationSettings = isRecommendationSettings(parsed.recommendationSettings)
      ? { ...DEFAULT_RECOMMENDATION_SETTINGS, ...parsed.recommendationSettings }
      : DEFAULT_RECOMMENDATION_SETTINGS;
    return {
      teamCount: parsed.teamCount ?? DEFAULT_DRAFT_CONFIG.teamCount,
      pickSlot: parsed.pickSlot ?? DEFAULT_DRAFT_CONFIG.pickSlot,
      scoringType: parsed.scoringType ?? DEFAULT_DRAFT_CONFIG.scoringType,
      rosterSlots,
      rounds: parsed.rounds ?? DEFAULT_DRAFT_CONFIG.rounds,
      recommendationSettings,
    };
  } catch {
    return DEFAULT_DRAFT_CONFIG;
  }
}

/**
 * Whether the user has ever saved a config, vs. just seeing defaults. Drives
 * the "no config set yet" inline prompt on the mode views (PRD.md's UI
 * layout: "any mode view shows an inline prompt to open Config rather than
 * blocking navigation").
 */
export function hasSavedDraftConfig(): boolean {
  try {
    return localStorage.getItem(DRAFT_CONFIG_KEY) !== null;
  } catch {
    return false;
  }
}

export function setDraftConfig(config: DraftConfig): void {
  try {
    localStorage.setItem(DRAFT_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // localStorage unavailable/full -- nothing else in this app can do
    // anything about it either, so degrade to in-memory-only for this session.
  }
}

/**
 * React hook wrapping get/set above -- reads the persisted config once on
 * mount, and every update both updates local state and persists immediately.
 */
export function useDraftConfig(): [DraftConfig, (next: DraftConfig) => void] {
  const [config, setConfigState] = useState<DraftConfig>(() => getDraftConfig());

  const updateDraftConfig = useCallback((next: DraftConfig) => {
    setConfigState(next);
    setDraftConfig(next);
  }, []);

  return [config, updateDraftConfig];
}
