import type { SleeperPlayerCache, SleeperPlayerStatus } from "@/lib/types";

/**
 * Live Sleeper client -- see IMPLEMENTATION_PLAN.md FR1.2/FR1.5 and PRD.md's
 * "Call frequency" section for why this exists.
 *
 * `/v1/players/nfl` is a ~14MB single-blob dump, keyed by `player_id` (verified
 * live, not an array). Sleeper's own docs say to call it at most once per day
 * and to persist the result yourself rather than re-fetching. So: fetch once,
 * immediately filter down to the fantasy-relevant positions and the handful of
 * fields actually used, and cache *that* (not the raw dump) in localStorage
 * with a 24h TTL. `/v1/state/nfl` is tiny and fetched live every time, no
 * caching concern.
 */

const SLEEPER_PLAYERS_URL = "https://api.sleeper.app/v1/players/nfl";
const SLEEPER_STATE_URL = "https://api.sleeper.app/v1/state/nfl";

const CACHE_KEY = "sleeperPlayerCache";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Sleeper's own position taxonomy (verified live) for the positions this app
 * cares about. Note Sleeper uses "DEF" for team defenses, not this app's
 * `Position` type's "DST" -- `SleeperPlayerStatus` doesn't carry position at
 * all, so no mapping is needed here, just a filter to shrink the cached set.
 */
const FANTASY_RELEVANT_SLEEPER_POSITIONS = new Set(["QB", "RB", "WR", "TE", "K", "DEF"]);

/** Shape of one value in the raw `/v1/players/nfl` response -- only the fields we read. */
interface RawSleeperPlayer {
  player_id: string;
  team: string | null;
  position: string | null;
  injury_status: string | null;
}

type RawSleeperPlayersResponse = Record<string, RawSleeperPlayer>;

/** Shape of the raw `/v1/state/nfl` response -- only the field we read. */
interface RawSleeperState {
  season: string;
}

function readRawCache(): SleeperPlayerCache | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(CACHE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SleeperPlayerCache>;
    if (typeof parsed.fetchedAt !== "string" || !Array.isArray(parsed.players)) return null;
    return { fetchedAt: parsed.fetchedAt, players: parsed.players };
  } catch {
    return null;
  }
}

function writeCache(cache: SleeperPlayerCache): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // localStorage unavailable/full -- the cache is a perf optimization, not
    // load-bearing for correctness within a single session, so degrade quietly.
  }
}

function isFresh(cache: SleeperPlayerCache): boolean {
  const fetchedAt = new Date(cache.fetchedAt).getTime();
  return Number.isFinite(fetchedAt) && Date.now() - fetchedAt < CACHE_TTL_MS;
}

function filterFantasyRelevant(raw: RawSleeperPlayersResponse): SleeperPlayerStatus[] {
  const players: SleeperPlayerStatus[] = [];
  for (const player of Object.values(raw)) {
    if (!player.position || !FANTASY_RELEVANT_SLEEPER_POSITIONS.has(player.position)) continue;
    players.push({
      id: player.player_id,
      team: player.team ?? "",
      injuryStatus: player.injury_status ?? null,
    });
  }
  return players;
}

async function fetchAndCachePlayers(): Promise<SleeperPlayerCache> {
  const res = await fetch(SLEEPER_PLAYERS_URL);
  if (!res.ok) {
    throw new Error(`Sleeper players fetch failed: ${res.status} ${res.statusText}`);
  }
  const raw = (await res.json()) as RawSleeperPlayersResponse;
  const cache: SleeperPlayerCache = {
    fetchedAt: new Date().toISOString(),
    players: filterFantasyRelevant(raw),
  };
  writeCache(cache);
  return cache;
}

/**
 * Returns the current Sleeper player-status cache, fetching live only if
 * there's no cache yet or the cached `fetchedAt` is more than 24h old.
 * Safe to call on every Config page mount -- a fresh cache is a no-op.
 */
export async function getSleeperPlayerCache(): Promise<SleeperPlayerCache> {
  const cached = readRawCache();
  if (cached && isFresh(cached)) return cached;
  try {
    return await fetchAndCachePlayers();
  } catch (err) {
    if (cached) {
      console.warn("Sleeper player refresh failed; using stale cache.", err);
      return cached;
    }
    throw err;
  }
}

/** Force-refetches Sleeper's player DB regardless of cache age. For the manual "Refresh now" control. */
export async function refreshSleeperPlayerCache(): Promise<SleeperPlayerCache> {
  return fetchAndCachePlayers();
}

/** Synchronous read of whatever is currently cached, without triggering a fetch. Null if nothing cached yet. */
export function getCachedSleeperPlayerStatus(): SleeperPlayerCache | null {
  return readRawCache();
}

/**
 * Current NFL season, derived live from Sleeper's `state/nfl` endpoint --
 * never hardcoded, per FR1.2. Tiny endpoint, no caching concern.
 */
export async function getSleeperSeason(): Promise<number> {
  const res = await fetch(SLEEPER_STATE_URL);
  if (!res.ok) {
    throw new Error(`Sleeper state fetch failed: ${res.status} ${res.statusText}`);
  }
  const state = (await res.json()) as RawSleeperState;
  const season = Number.parseInt(state.season, 10);
  if (!Number.isFinite(season)) {
    throw new Error(`Sleeper state returned an unparseable season: ${state.season}`);
  }
  return season;
}
