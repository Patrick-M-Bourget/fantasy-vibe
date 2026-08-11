import { Badge } from "@/components/ui/badge";
import type { Player } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Shared column template for the header and every row -- CSS grid, not flex.
 * Flex + a conditionally-rendered trailing badge (the injury tag) meant each
 * row's "available space" calculation depended on whether that badge existed,
 * so team/bye visibly drifted left/right row to row instead of forming real
 * columns. Grid tracks are sized independent of sibling content, so this is
 * the one definition both PlayerRowHeader and PlayerRow apply identically.
 *
 * `justify-items-start` pins every column's content to its track's left
 * edge explicitly -- grid's default ("normal", effectively stretch-then-
 * text-align-left for a plain span, but "start" for anything with its own
 * explicit width) left the STATUS column's `Badge` (which sets `w-fit`)
 * genuinely ambiguous. One explicit rule for the whole row beats relying on
 * that default resolving the same way for every column's content type.
 */
const ROW_GRID_COLUMNS =
  "grid grid-cols-[2.5rem_minmax(0,1fr)_3rem_3rem_3rem_3.5rem_minmax(5.5rem,auto)] items-center justify-items-start gap-3";

/** One decimal place, "--" for null -- shared by the ADP and PPG columns. */
function formatDecimal(value: number | null): string {
  return value !== null ? value.toFixed(1) : "--";
}

/**
 * Column legend -- rendered once by PlayerBoard, above the tier sections, not
 * per-row. Not sticky itself: PlayerBoard wraps this together with the
 * position filter in one shared `sticky top-0` container so both scroll as a
 * single unit -- two independent `sticky top-0` elements stacked in normal
 * flow would both pin to the same offset and overlap instead of stacking.
 */
export function PlayerRowHeader() {
  return (
    <div
      className={cn(
        ROW_GRID_COLUMNS,
        // border-l-2 border-transparent matches PlayerRow's always-reserved
        // hover-cue border exactly -- otherwise the header's content starts
        // 2px left of every row's, the same column-drift failure mode as
        // the flex/conditional-badge bug this file already fixed once.
        "border-b border-l-2 border-l-transparent bg-background px-3 py-1.5 text-label-sm leading-label-sm tracking-label-sm text-muted-foreground",
      )}
    >
      <span>POS</span>
      <span>PLAYER</span>
      <span>PPG</span>
      <span>ADP</span>
      <span>TEAM</span>
      <span>BYE</span>
      <span>STATUS</span>
    </div>
  );
}

/**
 * One player row -- built here in Phase 1 (FR1.4), reused unchanged by every
 * later phase (Live Draft's board, Mock Draft's your-turn board). Shows a
 * bare injury-status badge whenever `injuryStatus` is non-null -- one tag,
 * not a rich card (see PRD.md's Non-goals: the badge is a data-integrity
 * safeguard, not the start of the deferred rich-card backlog item). The
 * STATUS column always exists (empty when healthy), same grid template as
 * `PlayerRowHeader`, so it never affects earlier columns' positions.
 *
 * ADP is the raw draft-slot number (e.g. "4.2") for the configured
 * team-count bucket/scoring type -- `adpRank` is just its sort position.
 * PPG is `pointsPerGame`: a recency-weighted average of *actual* points
 * from the last 1-2 real seasons (scoring.ts), not a forward-looking
 * projection model -- both null ("--") for rookies and all DST/K (no
 * computed stats in v1, ranked via the ADP-only fallback in rankings.ts).
 *
 * No per-row tier badge -- tier is signaled by PlayerBoard's section
 * grouping/header, per PRD.md's UI layout ("the tier boundary itself is the
 * layout signal, not a cell value"). Repeating it per row would be clutter.
 */
export function PlayerRow({
  player,
  onSelect,
}: {
  player: Player;
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in the stateless Cheat Sheet. */
  onSelect?: (player: Player) => void;
}) {
  const clickable = onSelect !== undefined;

  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      onClick={clickable ? () => onSelect(player) : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") onSelect(player);
            }
          : undefined
      }
      className={cn(
        ROW_GRID_COLUMNS,
        "rounded-base border-l-2 border-transparent px-3 py-2 text-body-sm leading-body-sm",
        // Border is always rendered (transparent when idle) so it never
        // shifts row width on hover -- same fixed-box-model reasoning as the
        // grid template itself. Color only, no scale/shadow: DESIGN.md's
        // Motion section treats the grid as scanned, not admired.
        clickable &&
          "cursor-pointer transition-colors duration-150 ease-out hover:border-primary hover:bg-accent/70",
      )}
    >
      <span className="text-muted-foreground">{player.position}</span>
      <span className="min-w-0 truncate font-body-sm">{player.name}</span>
      <span className="text-muted-foreground">{formatDecimal(player.pointsPerGame)}</span>
      <span className="text-muted-foreground">{formatDecimal(player.adpValue)}</span>
      <span className="text-muted-foreground">{player.team}</span>
      <span className="text-muted-foreground">
        {player.byeWeek !== null ? `Bye ${player.byeWeek}` : "--"}
      </span>
      {player.injuryStatus ? (
        <Badge variant="destructive" className="w-fit">
          {player.injuryStatus}
        </Badge>
      ) : (
        <span />
      )}
    </div>
  );
}
