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
  /**
   * How many rounds THIS draft actually runs -- independent of
   * `rosterSlots`' totals. A real draft's round count and a roster's full
   * construction target are two different things (e.g. a 15-round draft
   * whose league plays a deeper bench the rest of the season); tying them
   * together was the old implicit behavior (draft "ended" whenever
   * `rosterSlots` summed full) and didn't hold for an abbreviated draft.
   * Both Live Draft and Mock Draft end at `teamCount * rounds` total picks
   * -- see `isDraftComplete` (draftState.ts).
   */
  rounds: number;
  /**
   * Personal recommendation preferences -- shape which players surface as
   * "Best value"/"Best at need" on YOUR "Recommended" panel only (Live
   * Draft, Mock Draft's your-turn view). Deliberately does NOT affect bot
   * opponents in Mock Draft: bots represent other real drafters, who don't
   * share your personal preferences, and `getRecommendations`
   * (RecommendationPanel.tsx) only applies this when a caller explicitly
   * passes it -- `simulator.ts`'s bot call site never does.
   */
  recommendationSettings: RecommendationSettings;
}

/** See `DraftConfig.recommendationSettings`' doc comment. */
export interface RecommendationSettings {
  /** Never surface a QB as "Best value" or "Best at need." */
  excludeQB: boolean;
  /** Never surface a DST as "Best value" or "Best at need." */
  excludeDST: boolean;
  /**
   * A kicker only becomes eligible for "Best at need" once the current
   * round is >= this -- a round-only gate, not stacked with the existing
   * "roster has no slack left" rule DST still uses (RecommendationPanel.tsx,
   * `noSlackLeft`). Doesn't affect "Best value" (position-blind by design;
   * a kicker essentially never has the single highest valueScore anyway,
   * since DST/K are ADP-ranked, not VORP-ranked -- see rankings.ts).
   */
  kickerMinRound: number;
}

export const DEFAULT_RECOMMENDATION_SETTINGS: RecommendationSettings = {
  excludeQB: false,
  excludeDST: false,
  kickerMinRound: 10,
};

/**
 * Per-season aggregate stats, already reduced from nflverse's weekly rows to
 * per-season totals + games played by `refresh-data.ts` (see IMPLEMENTATION_PLAN.md
 * FR1.2 -- raw weekly rows are never shipped to the browser). QB/RB/WR/TE only --
 * see `DstSeasonStats`/`KickerSeasonStats` for DST/K's own shapes.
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
 * Team-defense per-season aggregate, from nflverse's `stats_team_week`
 * release (team-level defensive stats) joined against `schedules/games.csv`
 * for points allowed. `pointsAllowedByTier` is a histogram of games played in
 * each standard DST points-allowed bracket -- counted here (a raw tally), not
 * scored here; `scoring.ts` owns the actual point value per bracket, same
 * separation-of-concerns as every other position.
 */
export interface DstSeasonStats {
  season: number;
  gamesPlayed: number;
  sacks: number;
  interceptions: number;
  fumbleRecoveries: number; // opponent fumbles recovered -- never your own team's
  defensiveTds: number; // INT/fumble-return TDs
  specialTeamsTds: number; // punt/kickoff-return TDs
  safeties: number;
  pointsAllowedByTier: {
    shutout: number; // games allowing 0 points
    oneToSix: number;
    sevenToThirteen: number;
    fourteenToTwenty: number;
    twentyOneToTwentySeven: number;
    twentyEightToThirtyFour: number;
    thirtyFivePlus: number;
  };
}

/**
 * Kicker per-season aggregate. Unlike DST, nflverse's kicking stats are
 * attributed per-player (keyed by `player_id`/gsis_id) in the same
 * `stats_player` weekly file QB/RB/WR/TE already use -- a kicker follows
 * the exact same join-by-gsis_id pipeline as skill positions, so a team's
 * kicker changing between seasons is handled correctly (stats stay with the
 * person, not the team). Field goals bucketed by distance, matching the
 * standard distance-tiered scoring most platforms use.
 */
export interface KickerSeasonStats {
  season: number;
  gamesPlayed: number;
  patMade: number;
  fgMade0to39: number;
  fgMade40to49: number;
  fgMade50Plus: number;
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
  seasonStats: PlayerSeasonStats[]; // QB/RB/WR/TE only -- most recent 1-2 seasons; empty for rookies and DST/K
  dstSeasonStats: DstSeasonStats[]; // DST only; always [] otherwise
  kickerSeasonStats: KickerSeasonStats[]; // K only; always [] otherwise
  byeWeek: number | null;
  /**
   * Sleeper's own season-total fantasy point projection for the upcoming
   * season, one number per scoring format (no team-count dimension -- unlike
   * ADP, a season projection doesn't vary by league size). Display-only
   * (PlayerRow's PROJ column) -- deliberately NOT wired into VORP/valueScore/
   * tiering; PPG (rankings.ts's own recency-weighted historical average)
   * stays the sole ranking input, per PRD.md's Non-goals. Null if Sleeper's
   * projections endpoint had no entry for this player (e.g. undrafted rookie
   * with no team situation yet).
   */
  projectedPoints: Record<ScoringType, number | null>;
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
  /** Sleeper's season-total projection for the configured scoring type -- see StaticPlayerRecord.projectedPoints' doc comment for why this is display-only. */
  projectedPoints: number | null;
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

/**
 * One saved Live Draft -- Live Draft supports multiple named, independently
 * resumable drafts (e.g. one real per real league), unlike Mock Draft's
 * single disposable `mockDraftState` run. `name` is auto-generated from
 * `createdAt` at creation time (no manual rename in v1).
 *
 * `teamCount`/`rounds` are frozen once this session has its first pick,
 * deliberately NOT read live from `DraftConfig` the way `scoringType`/
 * `rosterSlots`/`recommendationSettings` still are -- those only affect how
 * players are ranked/displayed today and are safe to always show fresh, but
 * `teamCount`/`rounds` determine snake-order pick attribution and
 * completion for THIS specific draft. Without freezing them, switching to
 * an older session after changing Config for a *different* league (a
 * realistic scenario now that multiple drafts are supported -- a 10-team
 * league and a 12-team league aren't unusual to both be tracking) would
 * silently misattribute or miscount that older draft's own picks. While
 * the session still has zero picks, these two mirror the live `DraftConfig`
 * (same "still syncable pre-pick, locked after" rule `DraftConfig.pickSlot`
 * -- carried in `state.pickSlot` -- already had before sessions existed).
 */
export interface LiveDraftSession {
  id: string;
  name: string;
  createdAt: string; // ISO timestamp
  teamCount: number;
  rounds: number;
  state: DraftState;
}
