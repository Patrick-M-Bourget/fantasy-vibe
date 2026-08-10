# Escalation Levels — fantasy-vibe

## L0 — Autonomous (proceed without asking)

- Reading files, searching code, running tests
- Fixing TypeScript errors, lints, typos
- Adding a component's section to `LibraryView.tsx`
- Adding a new shadcn primitive via `npx shadcn add` (vendor code, regenerated)
- Creating branches, staging changes

## L1 — Inform (proceed, then explain)

- Adding a new domain component to `src/components/draft/`
- Refactoring within a single file in `src/lib/`
- Running `npm run refresh-data` (hits FFC/nflverse/DynastyProcess over the
  network, but is explicitly the user-triggered, infrequent path by design)
- Minor DESIGN.md token adjustments (re-export and re-lint after)

## L2 — Propose (explain plan, wait for approval)

- Changing the `DraftConfig` / `DraftState` / `Player` shapes in
  `IMPLEMENTATION_PLAN.md`'s data model
- Changing the Sleeper cache TTL, the ADP/VORP blend formula, or the tier
  gap-detection algorithm
- Adding a new external data source
- Changes affecting more than 3 files
- Installing new npm dependencies

## L3 — Stop (do not proceed, flag for human)

- Pushing to `main` without explicit instruction
- Any change that fetches FFC or nflverse directly from the browser (CORS will
  fail anyway, but the underlying "add a proxy" instinct needs a human
  decision first — see `.agent/instructions.md`'s data-layer section)
- Removing the FFC attribution credit (a term of their free-use license)
- Collapsing `liveDraftState` and `mockDraftState` into shared state
- Architectural decisions affecting the whole ranking/data pipeline
