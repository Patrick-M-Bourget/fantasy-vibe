export type ScoringType = "standard" | "half-ppr" | "ppr";

export type Position = "QB" | "RB" | "WR" | "TE" | "DST" | "K";

export interface RosterSlots {
  QB: number;
  RB: number;
  WR: number;
  TE: number;
  FLEX: number;
  DST: number;
  K: number;
  BENCH: number;
}

/**
 * Positions eligible to fill a FLEX slot -- shared by `RosterPanel`'s
 * bucketing and `RecommendationPanel`'s need-check, which both need the exact
 * same eligibility rule (previously two independently-defined copies of this
 * same array, one commented "kept in sync with RosterPanel's bucketing" --
 * the two could still have silently drifted apart).
 */
export const FLEX_ELIGIBLE_POSITIONS: readonly Position[] = ["RB", "WR", "TE"];

export const DEFAULT_ROSTER_SLOTS: RosterSlots = {
  QB: 1,
  RB: 2,
  WR: 2,
  TE: 1,
  FLEX: 1,
  DST: 1,
  K: 1,
  BENCH: 6,
};

/** Your real draft position -- set once in Config, used by Live Draft's snake-order math. */
export interface DraftConfig {
  teamCount: number; // 8-14
  pickSlot: number; // 1..teamCount
  scoringType: ScoringType;
  rosterSlots: RosterSlots;
}

/**
 * Per-season aggregate stats, already reduced from nflverse's weekly rows to
 * per-season totals + games played by `refresh-data.ts` (see IMPLEMENTATION_PLAN.md
 * FR1.2 -- raw weekly rows are never shipped to the browser). DST/K are out of
 * scope for computed stats in v1 -- they get an empty `seasonStats` array and
 * fall back to ADP-only ranking via the same path used for rookies.
 */
export interface PlayerSeasonStats {
  season: number;
  gamesPlayed: number;
  passYards: number;
  passTds: number;
  interceptions: number;
  rushYards: number;
  rushTds: number;
  receptions: number;
  recYards: number;
  recTds: number;
  fumblesLost: number;
}

/**
 * FFC only publishes ADP for these four team counts (verified live -- 9/11/13
 * return an error). A DraftConfig.teamCount of 8-14 gets snapped to the
 * nearest of these before reading ADP -- see `snapToSupportedTeamCount` in
 * rankings.ts. ADP genuinely varies by league size (fewer teams = shallower
 * rosters = different positional scarcity), so this is a real dimension, not
 * a formality: a fixed single-team-count ADP baseline would silently give
 * every non-matching league size a slightly wrong cheat sheet.
 */
export type SupportedTeamCount = 8 | 10 | 12 | 14;

/** Static snapshot written by `refresh-data.ts` to `src/data/players.json`. */
export interface StaticPlayerRecord {
  id: string; // sleeper player_id -- the join key used everywhere at runtime
  name: string;
  position: Position;
  team: string; // team as of refresh time; sleeper.ts overrides at runtime if it changed
  adp: Record<SupportedTeamCount, Record<ScoringType, number | null>>; // null if unranked in that bucket/format
  seasonStats: PlayerSeasonStats[]; // most recent 1-2 seasons; empty for rookies and all DST/K
  byeWeek: number | null;
}

/** Written by `refresh-data.ts` to `src/data/meta.json`. */
export interface RefreshDataMeta {
  generatedAt: string; // ISO timestamp
  season: number; // derived from Sleeper's state/nfl endpoint at refresh time, never hardcoded
  matchSummary: {
    sleeperNflverseMatched: number;
    sleeperNflverseUnmatched: number;
    ffcAdpMatched: number;
    ffcAdpUnmatched: number;
  };
}

/** Live-fetched, cached in localStorage by `sleeper.ts` -- see FR1.2/FR1.5. */
export interface SleeperPlayerStatus {
  id: string; // sleeper player_id
  team: string;
  injuryStatus: string | null; // e.g. "Out", "IR", "Doubtful", "Questionable"
}

export interface SleeperPlayerCache {
  fetchedAt: string; // ISO timestamp
  players: SleeperPlayerStatus[];
}

/**
 * Fully assembled player used by the ranking engine and UI -- the output of
 * blending a StaticPlayerRecord with its live SleeperPlayerStatus and running
 * it through rankings.ts. `pointsPerGame`/`vorp` are null for rookies and all
 * DST/K (no computed stats in v1); ranking falls back to ADP rank alone for
 * those, per FR1.3.
 */
export interface Player {
  id: string;
  name: string;
  position: Position;
  team: string;
  byeWeek: number | null;
  injuryStatus: string | null;
  adpRank: number | null;
  adpValue: number | null; // the raw ADP number (e.g. 4.2) for the configured team-count bucket/scoring type -- adpRank is just its sort position
  pointsPerGame: number | null;
  vorp: number | null;
  valueScore: number; // higher is better; the blended ADP+VORP score tiers are computed from
  tier: number; // 1-6, capped to match DESIGN.md's 6-color tier-badge ramp
}

export interface DraftPick {
  pickNumber: number;
  teamSlot: number; // 1..teamCount
  playerId: string;
}

/**
 * Live Draft and Mock Draft are two independent instances of this, persisted
 * under separate localStorage keys (`liveDraftState`, `mockDraftState`) --
 * see IMPLEMENTATION_PLAN.md's data model section. `picks` is an ordered
 * array (not a map) so undo and the round-by-round summary are both trivial.
 */
export interface DraftState {
  pickSlot: number; // Live Draft syncs this from DraftConfig; Mock Draft lets it be overridden per run
  picks: DraftPick[];
  currentPick: number;
}
