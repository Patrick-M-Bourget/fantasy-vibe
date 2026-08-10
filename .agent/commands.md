# Commands — fantasy-vibe

## `start session`

1. Read `.agent/instructions.md`
2. Read `.agent/escalation-levels.md`
3. Read `DESIGN.md`
4. Run `git status` and `git log --oneline -8` to orient
5. Check `.agent/memory/` for the latest session journal and `lessons.md`
6. Confirm active branch and summarize what's in flight

## `end session`

1. Run `npx tsc -b && npx eslint .` — fix any errors before closing
2. Run `npm test` if `src/lib/` logic changed this session
3. Write a session journal to `.agent/memory/session-<date>a.md`; append any
   non-obvious pattern learned to `.agent/memory/lessons.md`
4. Summarize: what was completed, what's still open, any blockers

## `show components`

Run `npm run dev`, open `http://localhost:5173/components` — the living
component gallery (dev-only, not in the sidebar).

## `refresh data`

Run `npm run refresh-data` — pulls FFC ADP, nflverse stats/schedules, and the
DynastyProcess ID crosswalk, joins them, and writes `src/data/*.json`. Check
the match/unmatch summary it prints; a spike in unmatched entries means a join
broke, not that the data is just noisy. Needed once after a fresh clone (the
generated JSON is gitignored) and again whenever the data should be refreshed
(FFC/nflverse both update at most once a day, so there's no reason to run this
more than once daily).

## `audit dark theme`

Boot the dev server and visually scan (screenshot via Playwright if no browser
extension is connected):

- No dark-on-dark or light-on-light text anywhere
- Tier badges 1-4 (dark text) and 5-6 (light text) are both legible
- No literal-vs-interpolated Tailwind class regressions — see the two Tailwind
  v4 gotchas in `.agent/instructions.md` before adding any new dynamic class
