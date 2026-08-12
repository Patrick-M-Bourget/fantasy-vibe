import type { StaticPlayerRecord } from "@/lib/types";

/**
 * Loaded via `import.meta.glob` rather than a static `import` so nothing that
 * reads this crashes -- or fails typecheck -- if `refresh-data.ts` hasn't
 * been run yet. Zero matches resolves to an empty array either way, at both
 * dev and build time.
 *
 * One module-level load, imported by CheatSheet/LiveDraftBoard/
 * MockDraftSimulator -- previously each of those three files repeated this
 * exact glob+cast+fallback block itself.
 */
const playerModules = import.meta.glob("../data/players.json", { eager: true }) as Record<
  string,
  { default: StaticPlayerRecord[] }
>;

export const staticPlayers: StaticPlayerRecord[] = Object.values(playerModules)[0]?.default ?? [];
