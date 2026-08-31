# fantasy-vibe — PRD

## Context

A personal tool to help win a fantasy football draft: configure the draft (league size, pick slot, scoring type), pull in real NFL/fantasy data from free sources, and get help making picks — before, during, and via practice runs of a draft. Solo project, GitHub remote `Patrick-M-Bourget/fantasy-vibe`. See `IMPLEMENTATION_PLAN.md` for phases, data model, and verification.

## Goals

- Solo tool, runs locally, reusable every season (no hard deadline for a specific draft).
- Snake-draft, redraft leagues only — Standard / Half-PPR / PPR scoring.
- Three capabilities sharing one data/ranking core: pre-draft cheat sheet → live draft copilot → mock draft simulator.
- No backend server to operate. Static React app; the two data sources that are CORS-blocked in-browser are pulled by a local Node script instead of a hosted service.
- Built with shadcn/ui, dark-only theme, and a component structure that's reusable/scalable from day one — not bolted on later.

## Non-goals (v1 — explicitly out of scope)

- **Auction/salary-cap drafts.** Snake only.
- **Superflex/2QB, dynasty/keeper, or fully custom scoring.** Standard/Half-PPR/PPR only.
- **Multi-user / shared deployment / accounts.** Solo use; GitHub remote is for backup/history, not hosting for others.
- **Pick countdown timer** in the mock simulator. Self-paced.
- **Manual rank overrides** (drag-reorder). Algorithm's output is final for v1 -- `valueScore`/VORP/tier never take a personal-preference input. (Free-text per-player notes and a 1-4 star rating, both also originally in this category, are no longer deferred: neither one overrides rank, they're pure display/filter annotations -- see the NOTES and STAR columns, FR2.3.)
- **Rich player cards** (detailed box-score splits, injury/news blurbs, headlines). v1's columns are STAR (a personal 1-4 rating, click to set, filterable via a "Star" position-tab pill showing any rated player regardless of position — never fed into ranking), POS, PLAYER, TEAM, BYE, ADP (raw draft-slot number), PPG (points per game, recency-weighted from real past seasons — not a forward-looking projection), PROJ (Sleeper's own season-total forward-looking projection, display-only — see "Data sources" below; unlike PPG/ADP, never wired into `valueScore`/VORP/tiering), **a bare injury-status badge** (OUT/IR/Doubtful), and NOTES (free-text, per-player, user-authored — click-to-edit inline, same note shared identically across Cheat Sheet/Live Draft/Mock Draft, never fed into ranking) — see FR2.3 in `IMPLEMENTATION_PLAN.md`. None of these are the start of the deferred rich card, which means a full stat-line breakdown (rushing/receiving/passing splits) and news text, neither of which exist anywhere in v1.
- **Light mode.** Dark-only; no theme toggle, no light token set.

### Backlog (deferred, not forgotten)

Detailed box-score stat splits (rushing/receiving/passing breakdowns, beyond the PPG summary already shown) · injury/news blurbs and headlines · full rich player card · manual rank overrides via drag-reorder (personal tagging itself shipped -- see NOTES/STAR) · auction draft support · superflex/dynasty/custom scoring · pick timer · light mode.

## Data sources (researched and verified live via curl)

| Source                                                                                   | What it gives us                                                                                                                                                    | Free?                                            | Browser-fetchable (CORS)?                                                                                             |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| **Sleeper API** (`api.sleeper.app`)                                                      | Full NFL player DB (team, position, injury status — **no bye week**, see below), trending, season/week state. No key/auth.                                          | Yes                                              | **Yes** — confirmed `access-control-allow-origin: *`                                                                  |
| **Sleeper season projections** (`api.sleeper.app/projections/nfl/<year>`)                | Season-total fantasy point projections (pts_std/pts_half_ppr/pts_ppr) per player, joined directly by Sleeper's own `player_id` — the PROJ column. **Undocumented** (not part of Sleeper's public API docs, unlike the player DB above) — verified live 2026-08-31, real numbers for real players, could change/break without notice. | Yes                                              | **Yes** — confirmed `access-control-allow-origin: *`, but pulled via `refresh-data` anyway (~8.6MB, same batching as the other Node-side sources) |
| **ESPN hidden API** (`site.api.espn.com`)                                                | Live scores, injury/news feed. Undocumented, could change without notice.                                                                                           | Yes                                              | **Yes** — confirmed CORS open                                                                                         |
| **Fantasy Football Calculator API**                                                      | ADP by scoring format and team count — matches our "league type" config exactly.                                                                                    | Yes (personal/commercial, attribution requested) | **No** — no CORS headers                                                                                              |
| **nflverse** (`nflverse-data` GitHub releases)                                           | Historical weekly/seasonal stats, rosters, **schedules** (source of bye weeks — see below) — raw material for our own projections. CC BY 4.0.                       | Yes                                              | **Partial** — `raw.githubusercontent.com` is open, but release-asset CSVs redirect to a host with **no CORS headers** |
| **DynastyProcess player-ID crosswalk** (`dynastyprocess/data`, `files/db_playerids.csv`) | The missing link between sources: one row per player with `sleeper_id`, `gsis_id` (nflverse's key), `espn_id`, `yahoo_id`, etc. ~12k players, community-maintained. | Yes, open data                                   | **Yes** — confirmed CORS open on `raw.githubusercontent.com`                                                          |
| FantasyPros / SportsDataIO                                                               | Best rankings / trial data                                                                                                                                          | No clean free tier                               | Not used                                                                                                              |

**Architecture decision:** ADP (FFC), historical stats (nflverse), the ID crosswalk (DynastyProcess), and season projections (Sleeper) are pulled by a **Node data-refresh script** (`npm run refresh-data`), run locally — CORS doesn't apply outside a browser (the projections endpoint happens to be CORS-open too, but batching it into the same script as everything else avoids a second live-fetch code path for one field). Writes static JSON into `src/data/`. Sleeper's player DB is fetched **live, at runtime, from the browser** for v1 — its projections endpoint is not, despite being the same API, since it's a one-time-per-refresh bulk pull like FFC/nflverse, not the small per-session status check `sleeper.ts` does. ESPN is verified CORS-open and free but has no consumer in Phases 1–3 — it's not built until the injury/news-blurb backlog item is picked up, so there's no `espn.ts` client sitting unused in the meantime. Zero servers to host or operate.

**Storage strategy, stated plainly: nothing in this app calls an external API on every load. Every source is fetched once and persisted somewhere, and the app reads from that persisted copy the rest of the time.**

| Source                                            | Where it's stored                                              | Written when                                            | Read at runtime from                                                                       |
| ------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| FFC ADP, nflverse stats, DynastyProcess crosswalk, Sleeper season projections | `src/data/*.json` (disk)                                       | `npm run refresh-data` (manual, user-run)               | The static JSON files — zero network calls to these sources during normal app use    |
| Sleeper player DB (filtered)                      | `localStorage.sleeperPlayerCache` (browser)                    | Once, then again only after 24h or manual "Refresh now" | The cached entry — a normal app session makes **zero** Sleeper calls if the cache is fresh |
| `id-overrides.json`                               | `src/data/` (disk, committed — hand-maintained, not generated) | Whenever a name-match miss is found during testing      | Read by `refresh-data` on every run                                                        |

This is also why the two-tier "generated at" / "synced at" timestamps in FR1.5 matter: they're the user-visible proof that the app is reading from storage rather than quietly re-fetching, and the mechanism for noticing when that storage has gone stale enough to refresh.

**Call frequency — checked against each source's actual published policy, not assumed:**

- **Sleeper** (`/v1/players/nfl`): a 14MB single-blob dump (verified by pulling it live). Sleeper's own docs are explicit: _"please use this call sparingly, as it is intended only to be used once per day at most... you should save this information on your own servers... you do not need to call this endpoint more than once per day."_
  - `sleeper.ts` fetches once, immediately **filters down to the fantasy-relevant player set and the handful of fields actually used** (team, position, `status`, `injury_status`) — not the raw dump — and caches that small result in `localStorage` as `sleeperPlayerCache: { fetchedAt, players }`. Raw is 14MB; filtered is a few hundred players × 4 fields, comfortably under localStorage's typical 5-10MB/origin quota.
  - On app load: use the cache if `fetchedAt` is under **24 hours** old — matching Sleeper's stated maximum exactly. Otherwise auto-refetch once, not on every navigation between modes.
  - **Manual override:** a "Refresh player status" control (Config screen) force-refetches regardless of cache age — the direct answer to "let the user choose when to refresh," an occasional user-initiated exception that doesn't conflict with "sparingly."
- **Fantasy Football Calculator ADP**: _"Please do not call this API too frequently. The data only updates once per day."_ Already satisfied structurally — only ever called from the manually-run `npm run refresh-data` script. FFC's free-use terms also require **attribution** ("a link or mention of some kind") — a small credit line in the app footer/about area (FR1.6), a compliance requirement, not a design nicety.
- **nflverse / DynastyProcess** (both served from `raw.githubusercontent.com`): GitHub's current anonymous rate limit is 5,000 requests/hour/IP. `refresh-data` fetches a handful of files, run manually a few times a season at most — nowhere near the limit.
- The `refresh-data` snapshot writes a `generatedAt` timestamp into the JSON it produces, surfaced next to the manual Sleeper refresh in Config, so both freshness facts (rankings data vs. live player status) are visible in one place.

**Two data-correctness facts worth stating plainly, because they're easy to get subtly wrong:**

- **Sleeper's player objects do not include a bye week** (verified against the live payload). Bye week is a schedule fact, not a player fact: derive it from the nflverse schedule (which week each team has no game) keyed to the player's _current_ team from Sleeper.
- **Sleeper has no direct ID crosswalk of its own to nflverse or FFC.** The DynastyProcess file above is what actually joins Sleeper's `player_id` to nflverse's `gsis_id`. FFC has no ID system at all — ADP has to join by normalized name+position+team, which will have real edge cases (Jr./Sr./III suffixes, D/ST naming conventions, players who changed teams). `refresh-data` logs an unmatched-count on every run so a broken join surfaces immediately instead of silently dropping players from the cheat sheet.

## UI layouts (locked in via wireframe review)

**App shell — persistent sidebar**
One shared `DraftConfig` (teams/pick slot/scoring/roster) drives all three modes, so the sidebar always has 4 destinations: three mode views plus Config. Switching modes never loses your place — Cheat Sheet, Live Draft, and Mock Draft can all be mid-state simultaneously (e.g. leave a mock draft running, check the cheat sheet, come back).

```
+----------+----------------------------+
| fantasy- |                            |
|  vibe    |    [ Active mode content ] |
|----------|                            |
| Cheat    |                            |
|  Sheet   |                            |
| Live     |                            |
|  Draft   |                            |
| Mock     |                            |
|  Draft   |                            |
|----------|                            |
| Config o |                            |
+----------+----------------------------+
```

- First launch: no config set yet → any mode view shows an inline prompt to open Config rather than blocking navigation.
- Config screen itself: single-page form, not a wizard (only 3 required fields) — team count, pick slot, scoring type, plus a collapsed "Roster construction" section defaulting to 1QB/2RB/2WR/1TE/1FLEX/1DST/1K/6-bench.
- Same screen also surfaces the two data-freshness facts described under "Call frequency" above: "Rankings data generated: [date]" and "Player status synced: [date] — [Refresh now]" — so staleness is something the user can see and fix, not an invisible assumption.

**Cheat Sheet — tier-grouped sections, columnar rows with a sticky header**

```
[All] [QB] [RB] [WR] [TE] [DST] [K]

POS  PLAYER            TEAM  BYE    ADP   PPG   STATUS
-- Tier 1 --------------------------------------------------
WR   Ja'Marr Chase     CIN   Bye 6  4.0   20.8
RB   Bijan Robinson    ATL   Bye 11 1.9   21.2
WR   CeeDee Lamb       DAL   Bye 14 8.1   16.6
-- Tier 2 --------------------------------------------------
WR   Justin Jefferson  MIN   Bye 6  --    19.2  Questionable
RB   Christian McCaf.  SF    Bye 8  5.5   20.7  Out
...
```

Stateless beyond config: recomputes instantly if scoring type changes. Position pills filter which players appear, but tier grouping stays intact within the filtered set — a "Star" pill is mixed into that same single-select row (not a separate combinable toggle), filtering to any player with a rating regardless of position. The header row is sticky (stays visible while scrolling hundreds of rows) and uses one shared CSS grid column template with every row, so columns can't drift regardless of which rows happen to have a STATUS badge. ADP and PPG are the actual numbers driving `valueScore`/tier, surfaced for transparency. PROJ (Sleeper's season-total projection) sits next to them for comparison but is display-only — not wired into ranking at all, see Non-goals. NOTES and STAR are the two columns that aren't derived from any data source at all — free-text (NOTES, click-to-edit) or a 1-4 click-to-rate widget (STAR), both persisted by player id and shared identically across all three modes (`playerNotes.ts`/`playerRatings.ts`). The PLAYER name itself is a link — clicking it opens a Google search for fantasy football tips on that player in a new tab (not same-tab navigation), same shared-everywhere behavior as NOTES/STAR; on Live Draft/Mock Draft's clickable rows, clicking the name specifically never also marks the player drafted, only the rest of the row does that. None of these are a step toward the deferred rich player card.

**Live Draft Copilot — two-column, two states**

```
+------------------------------+---------------+
| [search players...]          | Your Roster   |
|                               |  QB: --       |
| Available players board       |  RB: -- --    |
| (tier-grouped, same as cheat  |  WR: -- --    |
| sheet, minus drafted players, |  TE: --       |
| click to mark drafted)        |  ...          |
|                               |---------------|
|                               | Recommended   |
|                               |  Best Value:  |
|                               |   Bijan R.    |
|                               |  Best@Need:   |
|                               |   T. Kelce    |
+------------------------------+---------------+
```

- **Empty state** (no picks marked yet): full board, empty roster slots, recommendations reflect the pure preseason cheat sheet.
- **In-progress state**: board shrinks as players are marked drafted, roster fills in, both recommendation slots update after every mark. State persists to `localStorage` continuously.
- **Finished state** (this session's own `rounds × teamCount` picks logged): board is replaced by a summary — a power ranking of every team (below), your full roster, every team's roster bucketed by position, and the full pick log.

**Power ranking** (shown on both Live Draft's and Mock Draft's finished screens): every team ranked 1..N by the total `projectedPoints` (Sleeper's season projection, see "Data sources") of that team's best possible STARTING lineup — named-slot capacity filled by the top players at that position, remaining RB/WR/TE competing for FLEX, bench never counted. Deliberately PROJ, not the live recommendation engine's own `valueScore` signal (see Non-goals) — a one-time forward-looking summary of "how many points is this team projected to score," computed independently of and never fed back into in-draft recommendations.

**Mock Draft Simulator — pick log, three states**

```
Pick Log:
 1.01  Team 1  -> Ja'Marr Chase
 1.02  Team 2  -> Bijan Robinson
 1.03  (you)   -> CeeDee Lamb
 1.04  Team 4  -> Justin Jefferson
 ...

[ Your Roster panel below ]
```

- **Setup**: reuses the shared `DraftConfig`'s team count/scoring/roster construction, but pick slot is a **per-run override** — practicing from slot 1 one run and slot 12 the next is the actual point of a mock simulator, and it shouldn't require touching your real draft config to do it.
- **In progress**: opponent picks resolve instantly and append to the log (ADP + light randomness). On your own turn, the log pauses and the same tier-grouped board from the Cheat Sheet/Live Draft appears inline so you pick from it.
- **Finished**: log freezes, replaced by a summary — a power ranking of every team (see Live Draft's own Finished state above), your full roster, and the complete round-by-round pick log for every team.
