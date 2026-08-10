# fantasy-vibe

A personal fantasy football draft assistant: a tiered pre-draft cheat sheet, a
live draft copilot, and a mock draft simulator, built on one shared
ADP/VORP-blended ranking engine.

See `PRD.md` for goals and non-goals, `IMPLEMENTATION_PLAN.md` for phases and
architecture, and `DESIGN.md` for the design system. `.agent/instructions.md`
has the load-bearing data-layer facts and two real Tailwind v4 gotchas hit
while building this.

## Development

```bash
npm install
npm run dev              # http://localhost:5173, /components for the gallery
npm run refresh-data     # pulls ADP/stats/crosswalk data (Phase 1+)
npx tsc -b && npx eslint .
npm test
```

Stack: React 19, Vite 8, TypeScript strict, Tailwind v4 + shadcn/ui, Vitest.
