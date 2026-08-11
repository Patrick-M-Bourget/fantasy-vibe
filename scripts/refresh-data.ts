/**
 * refresh-data.ts -- FR1.2 data layer.
 *
 * Manually-run Node script (`npm run refresh-data`) that fetches, joins, and
 * aggregates four free data sources into two static JSON files the app reads
 * at runtime:
 *   - src/data/players.json  (StaticPlayerRecord[])
 *   - src/data/meta.json     (RefreshDataMeta)
 *
 * NEVER imported by the browser bundle -- two of the four sources are
 * CORS-blocked client-side (verified with curl, see PRD.md "Data sources").
 * Sleeper's own runtime client (src/lib/sleeper.ts, built by another agent)
 * does its own live fetch of the small, filtered player-status shape; this
 * script's Sleeper fetch is a separate, one-time-per-run pull of the full
 * 14MB player dump used purely to build the player *universe* + ID join.
 *
 * Sources:
 *   1. Sleeper /v1/players/nfl   -- player universe + own gsis/espn/yahoo ids
 *   2. Sleeper /v1/state/nfl     -- current season (never hardcoded)
 *   3. DynastyProcess crosswalk  -- sleeper_id <-> gsis_id, fills gaps in (1)
 *   4. nflverse stats_player_week_<year>.csv + games.csv (schedule)
 *   5. Fantasy Football Calculator ADP -- 12 buckets: standard/half-ppr/ppr
 *      x each of the 4 team counts FFC actually supports (8/10/12/14)
 *
 * Player universe boundary (IMPLEMENTATION_PLAN.md "Player universe
 * boundary"): keep QB/RB/WR/TE/DST/K, then keep a player iff they have
 * `seasonStats.length > 0` OR a non-null ADP in at least one of the 12
 * (teamCount, format) buckets above. No separate Sleeper active/status
 * filter -- deliberately dropped, see the comment on buildUniverse().
 *
 * id-overrides.json shape (src/data/id-overrides.json, committed, hand-maintained):
 *   An array of `{ ffcName, ffcPosition, ffcTeam, sleeperId }` records. Each
 *   entry force-maps one exact FFC ADP row (matched on FFC's own `name` +
 *   `position` + `team` strings, pre-normalization) to a specific Sleeper
 *   `player_id`, for cases where the normalized-name+position+team heuristic
 *   below produces a wrong or missing match (traded player, name spelling
 *   drift, etc.) that's cheaper to hardcode than to generalize the
 *   heuristic for. Starts empty -- populate by hand when a real miss is
 *   found in the match-summary log this script prints on every run.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  StaticPlayerRecord,
  RefreshDataMeta,
  PlayerSeasonStats,
  Position,
  ScoringType,
  SupportedTeamCount,
} from "../src/lib/types.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "src", "data");
const PLAYERS_OUT = path.join(DATA_DIR, "players.json");
const META_OUT = path.join(DATA_DIR, "meta.json");
const OVERRIDES_PATH = path.join(DATA_DIR, "id-overrides.json");

const SLEEPER_PLAYERS_URL = "https://api.sleeper.app/v1/players/nfl";
const SLEEPER_STATE_URL = "https://api.sleeper.app/v1/state/nfl";
const CROSSWALK_URL =
  "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv";
const NFLVERSE_RELEASE_BASE = "https://github.com/nflverse/nflverse-data/releases/download";
const FFC_BASE = "https://fantasyfootballcalculator.com/api/v1/adp";

// Verified live 2026-08-10 (see IMPLEMENTATION_PLAN.md FR1.2): FFC only has
// ADP data for round-number league sizes. teams=9/11/13 return
// `{"status":"Error", ...}` with an empty players array for all three
// scoring formats; 8/10/12/14 all return real data.
//
// NOTE ON A SURPRISE FOUND WHILE VERIFYING THIS: types.ts's rationale for
// storing all four counts assumes ADP genuinely varies by league size.
// Checked live against real responses (multiple years -- 2023/2025/2026 --
// and both standard/ppr formats): FFC's `teams` query param currently
// returns byte-identical `meta.total_drafts` and per-player `adp` values
// across 8/10/12/14 for every combination tried. So today, all four buckets
// this script writes are real duplicates of the same underlying dataset, not
// genuinely-varying data -- store-all-four is still the correct, harmless
// thing to do (matches the type contract, costs nothing, and picks up real
// variance for free if/when FFC's data actually differentiates by size), but
// rankings.ts's team-count-based ADP blending won't see any effect from that
// dimension against live data until FFC's API changes.
const FFC_SUPPORTED_TEAM_COUNTS: SupportedTeamCount[] = [8, 10, 12, 14];

const SCORING_TYPES: ScoringType[] = ["standard", "half-ppr", "ppr"];

/** Sleeper's own position codes -> this app's Position type. Sleeper uses
 * "DEF" for team defense/special teams, not "DST". */
const SLEEPER_POSITION_MAP: Record<string, Position> = {
  QB: "QB",
  RB: "RB",
  WR: "WR",
  TE: "TE",
  DEF: "DST",
  K: "K",
};

/** FFC's position codes -> this app's Position type. FFC uses "DEF" for
 * defense (matches Sleeper) but "PK" for kicker (does not match Sleeper's "K"). */
const FFC_POSITION_MAP: Record<string, Position> = {
  QB: "QB",
  RB: "RB",
  WR: "WR",
  TE: "TE",
  DEF: "DST",
  PK: "K",
};

const SUFFIX_TOKENS = new Set(["jr", "sr", "ii", "iii", "iv", "v"]);

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`GET ${url} failed: ${res.status} ${res.statusText}`);
  }
  return res.text();
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`GET ${url} failed: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

/** Minimal RFC4180-ish CSV parser (handles quoted fields containing commas,
 * e.g. nflverse's headshot_url query strings). No external dependency --
 * this repo doesn't add new deps without asking. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else if (c === "\r") {
      // ignore -- CRLF handled by the following \n
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || r[0] !== "");
}

function parseCsvRecords(text: string): Record<string, string>[] {
  const rows = parseCsv(text);
  const header = rows[0];
  return rows.slice(1).map((row) => {
    const record: Record<string, string> = {};
    header.forEach((key, i) => {
      record[key] = row[i] ?? "";
    });
    return record;
  });
}

function num(v: string | undefined): number {
  if (v === undefined || v === "") return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Normalizes a player name for cross-source matching: strips diacritics
 * (verified live: FFC lists "Eddy Piñeiro", Sleeper stores the ASCII
 * "Eddy Pineiro" -- without this, every accented name silently mismatches),
 * lowercases, strips punctuation, drops Jr./Sr./II/III/IV/V suffix tokens.
 * Applied identically to both FFC and Sleeper names, so exact-string
 * correctness of the intermediate form doesn't matter -- only that both
 * sides collapse the same way (e.g. "Ja'Marr Chase" -> "ja marr chase"). */
function normalizeName(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip combining diacritical marks
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && !SUFFIX_TOKENS.has(tok))
    .join(" ");
}

// ---------------------------------------------------------------------------
// Source-specific shapes (only the fields this script actually reads)
// ---------------------------------------------------------------------------

interface SleeperStateResponse {
  season: string;
  season_type: string;
}

interface SleeperPlayerRaw {
  player_id: string;
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  position: string | null;
  team: string | null;
  active: boolean;
  gsis_id: string | null;
}

interface UniversePlayer {
  sleeperId: string;
  name: string;
  position: Position;
  team: string;
  gsisId: string | null;
}

interface FfcAdpPlayer {
  player_id: number;
  name: string;
  position: string;
  team: string;
  adp: number;
}

interface FfcAdpResponse {
  status: string;
  players: FfcAdpPlayer[];
}

interface IdOverrideEntry {
  ffcName: string;
  ffcPosition: string;
  ffcTeam: string;
  sleeperId: string;
}

// ---------------------------------------------------------------------------
// Step 1: season state
// ---------------------------------------------------------------------------

async function getSeason(): Promise<number> {
  const state = await fetchJson<SleeperStateResponse>(SLEEPER_STATE_URL);
  const season = Number(state.season);
  if (!Number.isFinite(season)) {
    throw new Error(
      `Could not derive season from Sleeper state response: ${JSON.stringify(state)}`,
    );
  }
  return season;
}

// ---------------------------------------------------------------------------
// Step 2: Sleeper player universe
// ---------------------------------------------------------------------------

/**
 * Position-only filter, per IMPLEMENTATION_PLAN.md's "Player universe
 * boundary" (point 1): keep QB/RB/WR/TE/DEF/K (mapped to our Position type),
 * drop everything else. Deliberately NOT filtering on Sleeper's `active`/
 * `status` fields here -- an earlier version of this script did, and it let
 * ~2,300 long-retired players through anyway (verified live: e.g. Ben
 * Roethlisberger shows `status: "Active", active: true, team: "PIT"` years
 * after retiring -- Sleeper's own status fields aren't reliable for this).
 * The real relevance filter (point 2 of the boundary doc: seasonStats OR any
 * ADP match across all 12 team-count/format buckets) is applied later in
 * main(), once stats + ADP are both available to check against.
 */
function buildUniverse(raw: Record<string, SleeperPlayerRaw>): UniversePlayer[] {
  const universe: UniversePlayer[] = [];
  for (const p of Object.values(raw)) {
    const mappedPosition = p.position ? SLEEPER_POSITION_MAP[p.position] : undefined;
    if (!mappedPosition) continue;

    const name = p.full_name ?? [p.first_name, p.last_name].filter(Boolean).join(" ");
    if (!name) continue;

    // Verified live 2026-08-10: Sleeper's own gsis_id field has a leading
    // whitespace defect on a real chunk of entries (866 of ~3,893 players
    // with a gsis_id at all -- e.g. " 00-0035228" instead of "00-0035228").
    // Left untrimmed, this silently breaks every downstream join against
    // nflverse's clean gsis_id strings for those players -- trim before
    // anything else touches it.
    const ownGsisId = p.gsis_id?.trim() || null;

    universe.push({
      sleeperId: p.player_id,
      name,
      position: mappedPosition,
      team: p.team ?? "",
      gsisId: ownGsisId,
    });
  }
  return universe;
}

// ---------------------------------------------------------------------------
// Step 3: DynastyProcess crosswalk
// ---------------------------------------------------------------------------

async function buildCrosswalk(): Promise<Map<string, string>> {
  const csv = await fetchText(CROSSWALK_URL);
  const records = parseCsvRecords(csv);
  const sleeperToGsis = new Map<string, string>();
  for (const r of records) {
    const sleeperId = r.sleeper_id?.trim();
    const gsisId = r.gsis_id?.trim();
    if (sleeperId && sleeperId !== "NA" && gsisId && gsisId !== "NA") {
      sleeperToGsis.set(sleeperId, gsisId);
    }
  }
  return sleeperToGsis;
}

// ---------------------------------------------------------------------------
// Step 4: nflverse weekly stats -> per-season aggregates, + schedule -> byes
// ---------------------------------------------------------------------------

const STATS_POSITIONS = new Set<Position>(["QB", "RB", "WR", "TE"]);

/**
 * Aggregates weekly rows down to per-season totals + games played, keyed by
 * gsis_id, for exactly the seasons requested. Only QB/RB/WR/TE rows are
 * accumulated -- DST/K are permanently out of scope for computed stats per
 * types.ts's PlayerSeasonStats comment, so their rows (nflverse's weekly
 * file does carry kicking stats) are skipped entirely rather than parsed
 * and discarded.
 */
async function aggregateSeasonStats(
  seasons: number[],
  wantedGsisIds: Set<string>,
): Promise<Map<string, Map<number, PlayerSeasonStats>>> {
  // gsisId -> season -> aggregate
  const result = new Map<string, Map<number, PlayerSeasonStats>>();

  for (const season of seasons) {
    const url = `${NFLVERSE_RELEASE_BASE}/stats_player/stats_player_week_${season}.csv`;
    console.log(`  fetching nflverse weekly stats: ${url}`);
    const csv = await fetchText(url);
    const records = parseCsvRecords(csv);

    for (const r of records) {
      if (r.season_type !== "REG") continue;
      const position = r.position as Position;
      if (!STATS_POSITIONS.has(position)) continue;
      const gsisId = r.player_id?.trim();
      if (!gsisId || !wantedGsisIds.has(gsisId)) continue;

      let bySeason = result.get(gsisId);
      if (!bySeason) {
        bySeason = new Map();
        result.set(gsisId, bySeason);
      }
      let agg = bySeason.get(season);
      if (!agg) {
        agg = {
          season,
          gamesPlayed: 0,
          passYards: 0,
          passTds: 0,
          interceptions: 0,
          rushYards: 0,
          rushTds: 0,
          receptions: 0,
          recYards: 0,
          recTds: 0,
          fumblesLost: 0,
        };
        bySeason.set(season, agg);
      }

      agg.gamesPlayed += 1;
      agg.passYards += num(r.passing_yards);
      agg.passTds += num(r.passing_tds);
      agg.interceptions += num(r.passing_interceptions);
      agg.rushYards += num(r.rushing_yards);
      agg.rushTds += num(r.rushing_tds);
      agg.receptions += num(r.receptions);
      agg.recYards += num(r.receiving_yards);
      agg.recTds += num(r.receiving_tds);
      agg.fumblesLost += num(r.fumbles_lost_total);
    }
  }

  return result;
}

/** Derives each team's bye week from the schedule: the one week (1-18, REG
 * games only) in which a team appears in neither `home_team` nor
 * `away_team`. Keyed to the *current* season (RefreshDataMeta.season), since
 * that's the schedule that matters for the draft ahead -- not the completed
 * seasons used for stats aggregation. */
async function buildByeWeeks(season: number): Promise<Map<string, number>> {
  const url = `${NFLVERSE_RELEASE_BASE}/schedules/games.csv`;
  console.log(`  fetching nflverse schedule: ${url}`);
  const csv = await fetchText(url);
  const records = parseCsvRecords(csv);

  const teamWeeks = new Map<string, Set<number>>();
  const allWeeks = new Set<number>();
  const allTeams = new Set<string>();

  for (const r of records) {
    if (r.game_type !== "REG" || Number(r.season) !== season) continue;
    const week = Number(r.week);
    allWeeks.add(week);
    for (const team of [r.home_team, r.away_team]) {
      allTeams.add(team);
      let weeks = teamWeeks.get(team);
      if (!weeks) {
        weeks = new Set();
        teamWeeks.set(team, weeks);
      }
      weeks.add(week);
    }
  }

  const byeWeeks = new Map<string, number>();
  for (const team of allTeams) {
    const played = teamWeeks.get(team) ?? new Set();
    for (const week of allWeeks) {
      if (!played.has(week)) {
        byeWeeks.set(team, week);
        break;
      }
    }
  }
  return byeWeeks;
}

// ---------------------------------------------------------------------------
// Step 5: FFC ADP
// ---------------------------------------------------------------------------

async function fetchFfcAdp(
  format: ScoringType,
  teams: number,
  year: number,
): Promise<FfcAdpPlayer[]> {
  const url = `${FFC_BASE}/${format}?teams=${teams}&year=${year}`;
  const res = await fetchJson<FfcAdpResponse>(url);
  if (res.status !== "Success" || !Array.isArray(res.players)) {
    return [];
  }
  return res.players;
}

function loadOverrides(): IdOverrideEntry[] {
  if (!existsSync(OVERRIDES_PATH)) return [];
  const raw = readFileSync(OVERRIDES_PATH, "utf8");
  const parsed = JSON.parse(raw) as IdOverrideEntry[];
  return Array.isArray(parsed) ? parsed : [];
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log("=== fantasy-vibe refresh-data ===\n");

  console.log("[1/7] Deriving season from Sleeper state/nfl...");
  const season = await getSeason();
  console.log(`  season: ${season}\n`);

  console.log("[2/7] Fetching Sleeper player universe (~14MB, once)...");
  const sleeperRaw = await fetchJson<Record<string, SleeperPlayerRaw>>(SLEEPER_PLAYERS_URL);
  const universe = buildUniverse(sleeperRaw);
  console.log(`  Sleeper universe after position filtering only: ${universe.length} players\n`);

  console.log("[3/7] Fetching DynastyProcess ID crosswalk...");
  const crosswalk = await buildCrosswalk();
  console.log(`  crosswalk entries with sleeper_id+gsis_id: ${crosswalk.size}\n`);

  // Resolve gsis_id for every skill-position player: own field first, then crosswalk.
  // (Match/unmatch counts against this are tallied later, after the
  // relevance filter, so the reported numbers reflect the actual shipped
  // universe rather than being dominated by retired-player noise we're
  // about to drop anyway.)
  for (const p of universe) {
    if (!STATS_POSITIONS.has(p.position)) continue; // DST/K never join to nflverse -- out of scope
    if (!p.gsisId) {
      p.gsisId = crosswalk.get(p.sleeperId) ?? null;
    }
  }

  console.log("[4/7] Fetching + aggregating nflverse weekly stats and schedule...");
  const completedSeasons = [season - 1, season - 2];
  const wantedGsisIds = new Set(
    universe
      .filter((p) => STATS_POSITIONS.has(p.position) && p.gsisId)
      .map((p) => p.gsisId as string),
  );
  const statsBySeason = await aggregateSeasonStats(completedSeasons, wantedGsisIds);
  const byeWeeks = await buildByeWeeks(season);
  console.log(
    `  aggregated stats for ${statsBySeason.size} players across seasons ${completedSeasons.join(", ")}`,
  );
  console.log(`  bye weeks derived for ${byeWeeks.size} teams\n`);

  console.log(
    "[5/7] Fetching Fantasy Football Calculator ADP (12 buckets: 4 team counts x 3 formats)...",
  );
  console.log(
    `  FFC-supported team counts (verified live): ${FFC_SUPPORTED_TEAM_COUNTS.join(", ")}` +
      ` -- storing all ${FFC_SUPPORTED_TEAM_COUNTS.length * SCORING_TYPES.length} (teamCount x format)` +
      ` combinations in StaticPlayerRecord.adp; snapping a configured 8-14 teamCount to the nearest of` +
      ` these four is rankings.ts's job at read time, not this script's.`,
  );

  const overrides = loadOverrides();
  const overrideIndex = new Map<string, string>();
  for (const o of overrides) {
    overrideIndex.set(`${o.ffcName}|${o.ffcPosition}|${o.ffcTeam}`, o.sleeperId);
  }

  const nameIndex = new Map<string, string>();
  // Team defenses get their own index keyed on position+team only (no name):
  // FFC lists them as "<City> Defense" (e.g. "Denver Defense") while Sleeper
  // stores the real team name (e.g. "Denver Broncos") -- a structural naming
  // difference between the two sources, not a one-off, and team+position
  // alone is already unambiguous (exactly one DST per team), so this isn't
  // heuristic-hacking a single case, it's the correct join key for the position.
  const dstIndex = new Map<string, string>();
  for (const p of universe) {
    if (!p.team) continue;
    if (p.position === "DST") {
      dstIndex.set(p.team, p.sleeperId);
    } else {
      nameIndex.set(`${normalizeName(p.name)}|${p.position}|${p.team}`, p.sleeperId);
    }
  }

  function emptyAdpRecord(): Record<SupportedTeamCount, Record<ScoringType, number | null>> {
    const emptyFormats = (): Record<ScoringType, number | null> => ({
      standard: null,
      "half-ppr": null,
      ppr: null,
    });
    return { 8: emptyFormats(), 10: emptyFormats(), 12: emptyFormats(), 14: emptyFormats() };
  }

  const adpByPlayer = new Map<
    string,
    Record<SupportedTeamCount, Record<ScoringType, number | null>>
  >();
  for (const p of universe) {
    adpByPlayer.set(p.sleeperId, emptyAdpRecord());
  }

  // Dedupe by FFC's own player_id, which stays stable across both team-count
  // and scoring-format query params -- a given real player is one entity
  // whether we found them in the 8-team or 14-team fetch.
  const ffcMatchStatusById = new Map<number, boolean>();
  // Relevance signal (Player universe boundary point 2): a Sleeper player is
  // "ADP-relevant" if matched in ANY of the 12 (teams x format) buckets.
  const matchedSleeperIds = new Set<string>();

  for (const teams of FFC_SUPPORTED_TEAM_COUNTS) {
    for (const format of SCORING_TYPES) {
      const players = await fetchFfcAdp(format, teams, season);
      console.log(`  teams=${teams} ${format}: ${players.length} FFC entries`);
      for (const fp of players) {
        const mappedPosition = FFC_POSITION_MAP[fp.position];
        if (!mappedPosition) continue;

        const overrideKey = `${fp.name}|${fp.position}|${fp.team}`;
        let sleeperId = overrideIndex.get(overrideKey);
        if (!sleeperId && mappedPosition === "DST") {
          sleeperId = dstIndex.get(fp.team);
        }
        if (!sleeperId) {
          const key = `${normalizeName(fp.name)}|${mappedPosition}|${fp.team}`;
          sleeperId = nameIndex.get(key);
        }

        if (sleeperId) {
          ffcMatchStatusById.set(fp.player_id, true);
          matchedSleeperIds.add(sleeperId);
          const entry = adpByPlayer.get(sleeperId);
          if (entry) entry[teams][format] = fp.adp;
        } else if (!ffcMatchStatusById.has(fp.player_id)) {
          ffcMatchStatusById.set(fp.player_id, false);
        }
      }
    }
  }
  console.log(`  unique FFC players matched across all 12 buckets: ${matchedSleeperIds.size}\n`);

  console.log("[6/7] Applying relevance filter (Player universe boundary point 2)...");
  // Keep a player iff they have real production in the lookback window OR
  // they showed up in at least one of the 12 ADP buckets. This is the single
  // existence-based rule from IMPLEMENTATION_PLAN.md's "Player universe
  // boundary" -- no separate active/status check layered on top.
  const relevantUniverse = universe.filter((p) => {
    const hasSeasonStats = !!(p.gsisId && (statsBySeason.get(p.gsisId)?.size ?? 0) > 0);
    return hasSeasonStats || matchedSleeperIds.has(p.sleeperId);
  });
  console.log(
    `  relevance filter: ${universe.length} -> ${relevantUniverse.length} players` +
      ` (dropped ${universe.length - relevantUniverse.length} with no seasonStats and no ADP match in any bucket)\n`,
  );

  // Match/unmatch summary is computed over the final, shipped universe --
  // this is what's actually meaningful to watch for a join regression, since
  // it's no longer diluted by retired players we're about to drop anyway.
  let sleeperNflverseMatched = 0;
  let sleeperNflverseUnmatched = 0;
  for (const p of relevantUniverse) {
    if (!STATS_POSITIONS.has(p.position)) continue; // DST/K never join to nflverse -- out of scope
    if (p.gsisId) sleeperNflverseMatched++;
    else sleeperNflverseUnmatched++;
  }

  let ffcAdpMatched = 0;
  let ffcAdpUnmatched = 0;
  for (const matched of ffcMatchStatusById.values()) {
    if (matched) ffcAdpMatched++;
    else ffcAdpUnmatched++;
  }
  console.log(`  FFC ADP matched: ${ffcAdpMatched}, unmatched: ${ffcAdpUnmatched}\n`);

  console.log("[7/7] Assembling and writing static snapshot...");
  const players: StaticPlayerRecord[] = relevantUniverse.map((p) => {
    const seasonStatsMap = p.gsisId ? statsBySeason.get(p.gsisId) : undefined;
    const seasonStats: PlayerSeasonStats[] = seasonStatsMap
      ? [...seasonStatsMap.values()].sort((a, b) => b.season - a.season).slice(0, 2)
      : [];

    return {
      id: p.sleeperId,
      name: p.name,
      position: p.position,
      team: p.team,
      adp: adpByPlayer.get(p.sleeperId) ?? emptyAdpRecord(),
      seasonStats,
      byeWeek: byeWeeks.get(p.team) ?? null,
    };
  });

  const meta: RefreshDataMeta = {
    generatedAt: new Date().toISOString(),
    season,
    matchSummary: {
      sleeperNflverseMatched,
      sleeperNflverseUnmatched,
      ffcAdpMatched,
      ffcAdpUnmatched,
    },
  };

  writeFileSync(PLAYERS_OUT, JSON.stringify(players, null, 2));
  writeFileSync(META_OUT, JSON.stringify(meta, null, 2));

  console.log(`\nWrote ${players.length} players to ${path.relative(process.cwd(), PLAYERS_OUT)}`);
  console.log(`Wrote meta to ${path.relative(process.cwd(), META_OUT)}`);
  console.log("\n=== Match summary ===");
  console.log(JSON.stringify(meta.matchSummary, null, 2));

  for (const spotCheckName of ["Josh Allen", "Christian McCaffrey"]) {
    const match = players.find((p) => p.name === spotCheckName);
    console.log(`\n--- spot check: ${spotCheckName} ---`);
    console.log(match ? JSON.stringify(match, null, 2) : "NOT FOUND");
  }
}

main().catch((err) => {
  console.error("refresh-data failed:", err);
  process.exitCode = 1;
});
