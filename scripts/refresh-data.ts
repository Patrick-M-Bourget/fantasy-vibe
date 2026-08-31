/**
 * refresh-data.ts -- FR1.2 data layer.
 *
 * Manually-run Node script (`npm run refresh-data`) that fetches, joins, and
 * aggregates five free data sources into two static JSON files the app reads
 * at runtime:
 *   - src/data/players.json  (StaticPlayerRecord[])
 *   - src/data/meta.json     (RefreshDataMeta)
 *
 * NEVER imported by the browser bundle -- two of the sources are
 * CORS-blocked client-side (verified with curl, see PRD.md "Data sources").
 * Sleeper's own runtime client (src/lib/sleeper.ts, built by another agent)
 * does its own live fetch of the small, filtered player-status shape; this
 * script's Sleeper fetch is a separate, one-time-per-run pull of the full
 * 14MB player dump used purely to build the player *universe* + ID join.
 *
 * Sources:
 *   1. Sleeper /v1/players/nfl        -- player universe + own gsis/espn/yahoo ids
 *   2. Sleeper /v1/state/nfl          -- current season (never hardcoded)
 *   3. DynastyProcess crosswalk       -- sleeper_id <-> gsis_id, fills gaps in (1)
 *   4. nflverse stats_player_week_<year>.csv -- QB/RB/WR/TE stats + K's own
 *      kicking stats (joined by gsis_id, same as skill positions)
 *   5. nflverse stats_team_week_<year>.csv   -- DST's defensive stats
 *      (joined by team abbreviation -- a defense has no gsis_id)
 *   6. nflverse schedules/games.csv          -- bye weeks (current season)
 *      + game scores (lookback seasons, for DST's points-allowed)
 *   7. Fantasy Football Calculator ADP -- 12 buckets: standard/half-ppr/ppr
 *      x each of the 4 team counts FFC actually supports (8/10/12/14)
 *   8. Sleeper /projections/nfl/<year>?season_type=regular -- season-total
 *      fantasy point projections (pts_std/pts_half_ppr/pts_ppr), joined
 *      directly by Sleeper's own player_id (no crosswalk needed -- this is
 *      Sleeper's own data, same ID space as the universe itself). UNDOCUMENTED:
 *      not part of Sleeper's public API docs, unlike sources 1-2 above --
 *      verified live 2026-08-31 (real season totals for real players, e.g.
 *      Josh Allen 361.5 PPR, ~8.6MB response, CORS-open) but Sleeper could
 *      change or remove it without notice. Display-only in the app (PROJ
 *      column) -- never wired into VORP/ranking, see
 *      StaticPlayerRecord.projectedPoints' doc comment.
 *
 * Player universe boundary (IMPLEMENTATION_PLAN.md "Player universe
 * boundary"): keep QB/RB/WR/TE/DST/K, then keep a player iff they have
 * `seasonStats.length > 0` (QB/RB/WR/TE), `dstSeasonStats.length > 0` (DST),
 * `kickerSeasonStats.length > 0` (K), a non-null ADP in at least one of
 * the 12 (teamCount, format) buckets above, OR a real depth-chart slot per
 * Sleeper's own `depth_chart_order` (added for rookies -- see the relevance
 * filter's own comment in main() for why stats/ADP alone silently dropped
 * ~90% of active rookies). No separate Sleeper active/status filter --
 * deliberately dropped, see the comment on buildUniverse().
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
  DstSeasonStats,
  KickerSeasonStats,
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
const SLEEPER_SEASON_PROJECTIONS_BASE = "https://api.sleeper.app/projections/nfl";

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

/**
 * Team abbreviations where nflverse's convention differs from Sleeper's --
 * applied whenever a map gets keyed by an nflverse team code that's later
 * looked up via Sleeper's `p.team` value. Found while adding DST stats:
 * nflverse uses "LA" for the Rams in both `stats_team_week` and
 * `schedules/games.csv`, while Sleeper uses "LAR" -- verified live in both
 * files (2026-08-11). This silently broke the Rams' bye week for every Rams
 * player (Stafford, Adams, ...) since Phase 1, since `byeWeeks.get(p.team)`
 * never matched -- caught as a side effect of this session's DST work, not
 * something DST-specific.
 */
const NFLVERSE_TEAM_TO_SLEEPER_TEAM: Record<string, string> = {
  LA: "LAR",
};

function normalizeNflverseTeam(team: string): string {
  return NFLVERSE_TEAM_TO_SLEEPER_TEAM[team] ?? team;
}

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
  depth_chart_order: number | null;
}

interface UniversePlayer {
  sleeperId: string;
  name: string;
  position: Position;
  team: string;
  gsisId: string | null;
  /** Sleeper's own depth-chart slot (1 = starter) for this player's position group -- null if not currently listed on one. See "Player universe boundary" point 2's use of this below. */
  depthChartOrder: number | null;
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

/**
 * One entry from Sleeper's undocumented season-projections endpoint --
 * `stats` fields are all optional since a player with no real projection yet
 * (e.g. a deep-roster rookie) still gets an entry, just with an empty/near-
 * empty `stats` object (verified live -- see this file's top doc comment).
 */
interface SleeperProjectionEntry {
  player_id: string;
  stats: {
    pts_std?: number;
    pts_half_ppr?: number;
    pts_ppr?: number;
  };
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
      depthChartOrder: p.depth_chart_order ?? null,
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

/** Positions that join nflverse via gsis_id -- K included, since nflverse
 * attributes kicking stats to the individual kicker (player_id), not the
 * team, in the same weekly file QB/RB/WR/TE already use. DST has no gsis_id
 * at all (see aggregateDstSeasonStats below) and isn't part of this join. */
const STATS_POSITIONS = new Set<Position>(["QB", "RB", "WR", "TE", "K"]);

/**
 * Aggregates weekly rows down to per-season totals + games played, in one
 * pass over each season's file -- producing BOTH the QB/RB/WR/TE aggregate
 * (`PlayerSeasonStats`) and the kicker aggregate (`KickerSeasonStats`) from
 * the same rows, keyed by gsis_id, rather than fetching the same ~large CSV
 * twice for two different position groups.
 */
async function aggregateSkillAndKickerSeasonStats(
  seasons: number[],
  wantedGsisIds: Set<string>,
): Promise<{
  skillBySeasonByGsis: Map<string, Map<number, PlayerSeasonStats>>;
  kickerBySeasonByGsis: Map<string, Map<number, KickerSeasonStats>>;
}> {
  const skillResult = new Map<string, Map<number, PlayerSeasonStats>>();
  const kickerResult = new Map<string, Map<number, KickerSeasonStats>>();

  for (const season of seasons) {
    const url = `${NFLVERSE_RELEASE_BASE}/stats_player/stats_player_week_${season}.csv`;
    console.log(`  fetching nflverse weekly player stats: ${url}`);
    const csv = await fetchText(url);
    const records = parseCsvRecords(csv);

    for (const r of records) {
      if (r.season_type !== "REG") continue;
      const position = r.position as Position;
      if (!STATS_POSITIONS.has(position)) continue;
      const gsisId = r.player_id?.trim();
      if (!gsisId || !wantedGsisIds.has(gsisId)) continue;

      if (position === "K") {
        let bySeason = kickerResult.get(gsisId);
        if (!bySeason) {
          bySeason = new Map();
          kickerResult.set(gsisId, bySeason);
        }
        let agg = bySeason.get(season);
        if (!agg) {
          agg = { season, gamesPlayed: 0, patMade: 0, fgMade0to39: 0, fgMade40to49: 0, fgMade50Plus: 0 };
          bySeason.set(season, agg);
        }
        agg.gamesPlayed += 1;
        agg.patMade += num(r.pat_made);
        agg.fgMade0to39 += num(r.fg_made_0_19) + num(r.fg_made_20_29) + num(r.fg_made_30_39);
        agg.fgMade40to49 += num(r.fg_made_40_49);
        agg.fgMade50Plus += num(r.fg_made_50_59) + num(r.fg_made_60_);
        continue;
      }

      let bySeason = skillResult.get(gsisId);
      if (!bySeason) {
        bySeason = new Map();
        skillResult.set(gsisId, bySeason);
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

  return { skillBySeasonByGsis: skillResult, kickerBySeasonByGsis: kickerResult };
}

interface ScheduleRow {
  gameId: string;
  season: number;
  gameType: string;
  week: number;
  homeTeam: string;
  awayTeam: string;
  homeScore: number | null;
  awayScore: number | null;
}

/** Fetches nflverse's full schedule once -- reused for both bye weeks
 * (current season) and DST's points-allowed (lookback seasons), instead of
 * re-fetching the same all-time CSV once per use. */
async function fetchScheduleRows(): Promise<ScheduleRow[]> {
  const url = `${NFLVERSE_RELEASE_BASE}/schedules/games.csv`;
  console.log(`  fetching nflverse schedule: ${url}`);
  const csv = await fetchText(url);
  return parseCsvRecords(csv).map((r) => ({
    gameId: r.game_id,
    season: Number(r.season),
    gameType: r.game_type,
    week: Number(r.week),
    homeTeam: r.home_team,
    awayTeam: r.away_team,
    homeScore: r.home_score === "" ? null : Number(r.home_score),
    awayScore: r.away_score === "" ? null : Number(r.away_score),
  }));
}

/** Derives each team's bye week from the schedule: the one week (1-18, REG
 * games only) in which a team appears in neither `home_team` nor
 * `away_team`. Keyed to the *current* season (RefreshDataMeta.season), since
 * that's the schedule that matters for the draft ahead -- not the completed
 * seasons used for stats aggregation. */
function buildByeWeeks(scheduleRows: ScheduleRow[], season: number): Map<string, number> {
  const teamWeeks = new Map<string, Set<number>>();
  const allWeeks = new Set<number>();
  const allTeams = new Set<string>();

  for (const r of scheduleRows) {
    if (r.gameType !== "REG" || r.season !== season) continue;
    allWeeks.add(r.week);
    for (const rawTeam of [r.homeTeam, r.awayTeam]) {
      const team = normalizeNflverseTeam(rawTeam);
      allTeams.add(team);
      let weeks = teamWeeks.get(team);
      if (!weeks) {
        weeks = new Set();
        teamWeeks.set(team, weeks);
      }
      weeks.add(r.week);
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

/** Points a team's defense allowed in one game -- the opponent's score.
 * Null if the game's score isn't in the schedule (shouldn't happen for a
 * completed REG-season game, but the schedule format isn't this script's
 * to guarantee). */
function pointsAllowedInGame(scheduleByGameId: Map<string, ScheduleRow>, gameId: string, team: string): number | null {
  const game = scheduleByGameId.get(gameId);
  if (!game) return null;
  if (game.homeTeam === team) return game.awayScore;
  if (game.awayTeam === team) return game.homeScore;
  return null;
}

/** Standard DST points-allowed brackets -- see scoring.ts's
 * POINTS_ALLOWED_TIER_VALUES for the point value each bracket is worth. */
function pointsAllowedTier(points: number): keyof DstSeasonStats["pointsAllowedByTier"] {
  if (points === 0) return "shutout";
  if (points <= 6) return "oneToSix";
  if (points <= 13) return "sevenToThirteen";
  if (points <= 20) return "fourteenToTwenty";
  if (points <= 27) return "twentyOneToTwentySeven";
  if (points <= 34) return "twentyEightToThirtyFour";
  return "thirtyFivePlus";
}

function emptyDstSeasonStats(season: number): DstSeasonStats {
  return {
    season,
    gamesPlayed: 0,
    sacks: 0,
    interceptions: 0,
    fumbleRecoveries: 0,
    defensiveTds: 0,
    specialTeamsTds: 0,
    safeties: 0,
    pointsAllowedByTier: {
      shutout: 0,
      oneToSix: 0,
      sevenToThirteen: 0,
      fourteenToTwenty: 0,
      twentyOneToTwentySeven: 0,
      twentyEightToThirtyFour: 0,
      thirtyFivePlus: 0,
    },
  };
}

/**
 * Aggregates team-level defensive stats per season, keyed by team
 * abbreviation (a defense has no gsis_id -- Sleeper's own DST universe is
 * already keyed by team, see buildUniverse's dstIndex usage in main()).
 * Points allowed comes from joining each row's `game_id` against the
 * schedule for that game's final score, per `pointsAllowedInGame`.
 */
async function aggregateDstSeasonStats(
  seasons: number[],
  scheduleByGameId: Map<string, ScheduleRow>,
): Promise<Map<string, Map<number, DstSeasonStats>>> {
  const result = new Map<string, Map<number, DstSeasonStats>>();

  for (const season of seasons) {
    const url = `${NFLVERSE_RELEASE_BASE}/stats_team/stats_team_week_${season}.csv`;
    console.log(`  fetching nflverse weekly team stats: ${url}`);
    const csv = await fetchText(url);
    const records = parseCsvRecords(csv);

    for (const r of records) {
      if (r.season_type !== "REG") continue;
      const rawTeam = r.team;
      if (!rawTeam) continue;
      // `pointsAllowedInGame` needs the RAW nflverse code -- the schedule
      // it's joining against uses that same convention (e.g. "LA," not
      // "LAR"). Only the map this function returns (looked up later via
      // Sleeper's p.team) gets the normalized key.
      const team = normalizeNflverseTeam(rawTeam);

      let bySeason = result.get(team);
      if (!bySeason) {
        bySeason = new Map();
        result.set(team, bySeason);
      }
      let agg = bySeason.get(season);
      if (!agg) {
        agg = emptyDstSeasonStats(season);
        bySeason.set(season, agg);
      }

      agg.gamesPlayed += 1;
      agg.sacks += num(r.def_sacks);
      agg.interceptions += num(r.def_interceptions);
      agg.fumbleRecoveries += num(r.fumble_recovery_opp);
      agg.defensiveTds += num(r.def_tds);
      agg.specialTeamsTds += num(r.special_teams_tds);
      agg.safeties += num(r.def_safeties);

      const pointsAllowed = pointsAllowedInGame(scheduleByGameId, r.game_id, rawTeam);
      if (pointsAllowed !== null) {
        agg.pointsAllowedByTier[pointsAllowedTier(pointsAllowed)] += 1;
      }
    }
  }

  return result;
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
// Step 6: Sleeper season-total projections
// ---------------------------------------------------------------------------

function emptyProjectedPoints(): Record<ScoringType, number | null> {
  return { standard: null, "half-ppr": null, ppr: null };
}

/**
 * One request, joined directly by Sleeper's own player_id -- no crosswalk or
 * name-matching needed (unlike FFC's ADP join above), since this IS Sleeper's
 * data, already in the same ID space as buildUniverse()'s own sleeperId.
 */
async function buildProjectedPoints(
  season: number,
): Promise<Map<string, Record<ScoringType, number | null>>> {
  const url = `${SLEEPER_SEASON_PROJECTIONS_BASE}/${season}?season_type=regular`;
  const entries = await fetchJson<SleeperProjectionEntry[]>(url);

  const result = new Map<string, Record<ScoringType, number | null>>();
  for (const entry of entries) {
    if (!entry.player_id) continue;
    result.set(entry.player_id, {
      standard: entry.stats.pts_std ?? null,
      "half-ppr": entry.stats.pts_half_ppr ?? null,
      ppr: entry.stats.pts_ppr ?? null,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  console.log("=== fantasy-vibe refresh-data ===\n");

  console.log("[1/8] Deriving season from Sleeper state/nfl...");
  const season = await getSeason();
  console.log(`  season: ${season}\n`);

  console.log("[2/8] Fetching Sleeper player universe (~14MB, once)...");
  const sleeperRaw = await fetchJson<Record<string, SleeperPlayerRaw>>(SLEEPER_PLAYERS_URL);
  const universe = buildUniverse(sleeperRaw);
  console.log(`  Sleeper universe after position filtering only: ${universe.length} players\n`);

  console.log("[3/8] Fetching DynastyProcess ID crosswalk...");
  const crosswalk = await buildCrosswalk();
  console.log(`  crosswalk entries with sleeper_id+gsis_id: ${crosswalk.size}\n`);

  // Resolve gsis_id for every player who joins via it: own field first, then
  // crosswalk. DST never joins this way at all -- see aggregateDstSeasonStats.
  // (Match/unmatch counts against this are tallied later, after the
  // relevance filter, so the reported numbers reflect the actual shipped
  // universe rather than being dominated by retired-player noise we're
  // about to drop anyway.)
  for (const p of universe) {
    if (!STATS_POSITIONS.has(p.position)) continue;
    if (!p.gsisId) {
      p.gsisId = crosswalk.get(p.sleeperId) ?? null;
    }
  }

  console.log("[4/8] Fetching + aggregating nflverse weekly stats and schedule...");
  const completedSeasons = [season - 1, season - 2];
  const wantedGsisIds = new Set(
    universe
      .filter((p) => STATS_POSITIONS.has(p.position) && p.gsisId)
      .map((p) => p.gsisId as string),
  );
  const { skillBySeasonByGsis, kickerBySeasonByGsis } = await aggregateSkillAndKickerSeasonStats(
    completedSeasons,
    wantedGsisIds,
  );
  const scheduleRows = await fetchScheduleRows();
  const byeWeeks = buildByeWeeks(scheduleRows, season);
  const scheduleByGameId = new Map(scheduleRows.map((r) => [r.gameId, r]));
  const dstStatsByTeam = await aggregateDstSeasonStats(completedSeasons, scheduleByGameId);
  console.log(
    `  aggregated skill stats for ${skillBySeasonByGsis.size} players, kicking stats for` +
      ` ${kickerBySeasonByGsis.size} kickers, defensive stats for ${dstStatsByTeam.size} teams` +
      ` across seasons ${completedSeasons.join(", ")}`,
  );
  console.log(`  bye weeks derived for ${byeWeeks.size} teams\n`);

  console.log(
    "[5/8] Fetching Fantasy Football Calculator ADP (12 buckets: 4 team counts x 3 formats)...",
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

  console.log("[6/8] Fetching Sleeper season-total point projections (undocumented endpoint)...");
  const projectedPointsBySleeperId = await buildProjectedPoints(season);
  const projectedPointsMatched = universe.filter((p) =>
    projectedPointsBySleeperId.has(p.sleeperId),
  ).length;
  console.log(
    `  projections fetched for ${projectedPointsBySleeperId.size} players total;` +
      ` ${projectedPointsMatched} of ${universe.length} in this run's universe have an entry\n`,
  );

  console.log("[7/8] Applying relevance filter (Player universe boundary point 2)...");
  // Keep a player iff they have real production in the lookback window
  // (checked via whichever of the three stats maps applies to their
  // position), OR they showed up in at least one of the 12 ADP buckets, OR
  // Sleeper currently lists them on their team's real depth chart
  // (`depthChartOrder !== null`). This is IMPLEMENTATION_PLAN.md's "Player
  // universe boundary" -- no separate active/status check layered on top.
  //
  // The depth-chart clause exists specifically for rookies: they have no
  // prior-season stats by construction, and FFC's ADP only covers players
  // people are actually drafting in mocks -- a real, currently-rostered
  // rookie (e.g. a WR3/WR4 a team drafted or signed) can legitimately have
  // neither, and was being silently dropped entirely. Verified live
  // 2026-08-31: 294 of 316 active rookies in Sleeper's own data had no
  // stats and no ADP match; of those, 60 have a real depth-chart slot
  // (`depth_chart_order` 1-7) -- the other 234 have no depth-chart listing
  // at all (genuine camp bodies) and stay excluded. Deliberately NOT
  // "include every active rookie" -- that would have flooded the sheet
  // with players who have ~0 realistic chance of fantasy relevance this
  // season; a real depth-chart slot is a meaningfully stronger signal.
  function hasRealProduction(p: UniversePlayer): boolean {
    return p.position === "DST"
      ? (dstStatsByTeam.get(p.team)?.size ?? 0) > 0
      : p.position === "K"
        ? !!(p.gsisId && (kickerBySeasonByGsis.get(p.gsisId)?.size ?? 0) > 0)
        : !!(p.gsisId && (skillBySeasonByGsis.get(p.gsisId)?.size ?? 0) > 0);
  }

  const relevantUniverse = universe.filter(
    (p) => hasRealProduction(p) || matchedSleeperIds.has(p.sleeperId) || p.depthChartOrder !== null,
  );
  const keptViaDepthChartOnly = relevantUniverse.filter(
    (p) => !hasRealProduction(p) && !matchedSleeperIds.has(p.sleeperId) && p.depthChartOrder !== null,
  ).length;
  console.log(
    `  relevance filter: ${universe.length} -> ${relevantUniverse.length} players` +
      ` (dropped ${universe.length - relevantUniverse.length} with no seasonStats, no ADP match in any` +
      ` bucket, and no depth-chart slot; ${keptViaDepthChartOnly} kept via depth-chart slot alone)\n`,
  );

  // Match/unmatch summary is computed over the final, shipped universe --
  // this is what's actually meaningful to watch for a join regression, since
  // it's no longer diluted by retired players we're about to drop anyway.
  // Covers QB/RB/WR/TE/K (everyone that joins via gsis_id) -- DST joins via
  // team abbreviation instead, tracked separately in the [4/8] log above.
  let sleeperNflverseMatched = 0;
  let sleeperNflverseUnmatched = 0;
  for (const p of relevantUniverse) {
    if (!STATS_POSITIONS.has(p.position)) continue;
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

  console.log("[8/8] Assembling and writing static snapshot...");
  const players: StaticPlayerRecord[] = relevantUniverse.map((p) => {
    const skillStatsMap = p.gsisId ? skillBySeasonByGsis.get(p.gsisId) : undefined;
    const seasonStats: PlayerSeasonStats[] = skillStatsMap
      ? [...skillStatsMap.values()].sort((a, b) => b.season - a.season).slice(0, 2)
      : [];

    const kickerStatsMap = p.position === "K" && p.gsisId ? kickerBySeasonByGsis.get(p.gsisId) : undefined;
    const kickerSeasonStats: KickerSeasonStats[] = kickerStatsMap
      ? [...kickerStatsMap.values()].sort((a, b) => b.season - a.season).slice(0, 2)
      : [];

    const dstStatsMap = p.position === "DST" ? dstStatsByTeam.get(p.team) : undefined;
    const dstSeasonStats: DstSeasonStats[] = dstStatsMap
      ? [...dstStatsMap.values()].sort((a, b) => b.season - a.season).slice(0, 2)
      : [];

    return {
      id: p.sleeperId,
      name: p.name,
      position: p.position,
      team: p.team,
      adp: adpByPlayer.get(p.sleeperId) ?? emptyAdpRecord(),
      seasonStats,
      dstSeasonStats,
      kickerSeasonStats,
      byeWeek: byeWeeks.get(p.team) ?? null,
      projectedPoints: projectedPointsBySleeperId.get(p.sleeperId) ?? emptyProjectedPoints(),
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

  const dstSpotCheck = players.find((p) => p.position === "DST" && p.dstSeasonStats.length > 0);
  console.log(`\n--- spot check: a DST with real defensive stats ---`);
  console.log(dstSpotCheck ? JSON.stringify(dstSpotCheck, null, 2) : "NONE FOUND -- DST stats pipeline may be broken");

  const kSpotCheck = players.find((p) => p.position === "K" && p.kickerSeasonStats.length > 0);
  console.log(`\n--- spot check: a kicker with real kicking stats ---`);
  console.log(kSpotCheck ? JSON.stringify(kSpotCheck, null, 2) : "NONE FOUND -- kicker stats pipeline may be broken");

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
