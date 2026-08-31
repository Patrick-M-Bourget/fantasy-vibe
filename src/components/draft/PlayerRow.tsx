import { ChevronDown, ChevronsUpDown, ChevronUp } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Player } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The subset of columns a user can sort by -- STATUS has no natural order, so it's excluded. */
export type SortColumn = "POS" | "PLAYER" | "PPG" | "PROJ" | "ADP" | "TEAM" | "BYE";
export type SortDirection = "asc" | "desc";

/** Exported so PlayerBoard's mobile sort control (a Select, standing in for the column-header buttons hidden below `md`) can build its options from the same list. */
export const SORTABLE_COLUMNS: readonly { key: SortColumn; label: string }[] = [
  { key: "POS", label: "POS" },
  { key: "PLAYER", label: "PLAYER" },
  { key: "PPG", label: "PPG" },
  { key: "PROJ", label: "PROJ" },
  { key: "ADP", label: "ADP" },
  { key: "TEAM", label: "TEAM" },
  { key: "BYE", label: "BYE" },
];

/**
 * Shared column template for the header and every row -- CSS grid, not flex.
 * Every track is a fixed length (STATUS included -- 6.5rem comfortably fits
 * "Questionable", the longest real injury-status label, with Badge's own
 * `overflow-hidden` as a fallback for anything longer). Each PlayerRow is
 * its OWN grid container, not a shared row of one master grid, so a track
 * with a variable width (a `minmax(_, auto)` STATUS column, previously) can
 * size differently row to row depending on THAT row's own badge content --
 * on any row with a badge, the wider STATUS track ate into that row's `1fr`
 * PLAYER column, silently shifting PPG/ADP/TEAM left only on rows with a
 * badge. Fixed widths on every non-1fr track make row layout depend only on
 * the template, never on a given row's own content.
 *
 * `justify-items-start` pins every column's content to its track's left
 * edge explicitly, since grid's default resolves differently depending on
 * whether a cell's content has its own explicit width (the Badge does, via
 * `w-fit`) or not.
 *
 * `hidden md:grid`: eight fixed-width columns plus gaps run well past a
 * phone's viewport width, forcing the whole row into horizontal scroll --
 * there's no fluid reflow that keeps seven numeric/text columns legible at
 * 375px. Below `md` (768px, this app's one existing breakpoint -- see
 * `use-mobile.ts`), this template -- and everything using it, including
 * `PlayerRowHeader` -- disappears entirely in favor of PlayerRow's own
 * stacked mobile layout below.
 *
 * PROJ gets 3.5rem, not PPG's 3rem -- a season total ("320.4") runs a digit
 * wider than a per-game average ("22.9"), same reasoning as BYE's own
 * 3.5rem for "Bye 14".
 */
const ROW_GRID_COLUMNS =
  "hidden md:grid md:grid-cols-[2.5rem_minmax(0,1fr)_3rem_3.5rem_3rem_3rem_3.5rem_6.5rem] md:items-center md:justify-items-start md:row-column-gap";

/** One decimal place, "--" for null -- shared by the ADP and PPG columns. */
function formatDecimal(value: number | null): string {
  return value !== null ? value.toFixed(1) : "--";
}

/** Matches `highlightLabelFor` (PlayerBoard.tsx) exactly -- the only 3 strings that prop ever produces. */
const HIGHLIGHT_LABEL_TOOLTIPS: Record<string, string> = {
  "Best value": "The highest-value player still available, regardless of position.",
  "Best at need": "The best player available at a position your roster still needs.",
  "Best value & need": "The highest-value player available, and it fills a roster need.",
};

/**
 * Keyed on Sleeper's own `injury_status` strings (see sleeper.ts) -- not
 * exhaustive, since that's third-party data with no fixed enum on our side.
 * Falls back to a plain restatement rather than nothing for any status this
 * list doesn't cover.
 */
const INJURY_STATUS_TOOLTIPS: Record<string, string> = {
  Questionable: "Uncertain to play -- a game-time decision.",
  Doubtful: "Unlikely to play.",
  Out: "Ruled out for this game.",
  IR: "On injured reserve -- out long-term.",
  PUP: "On the physically-unable-to-perform list -- out long-term.",
  Sus: "Suspended for this game.",
};

function injuryStatusTooltip(status: string): string {
  return INJURY_STATUS_TOOLTIPS[status] ?? `Injury designation: ${status}.`;
}

const ROSTER_FULL_TOOLTIP =
  "No open roster slot for this position -- every named slot, FLEX, and bench spot is filled.";

function SortableColumnHeader({
  column,
  label,
  sortColumn,
  sortDirection,
  onSort,
}: {
  column: SortColumn;
  label: string;
  sortColumn: SortColumn;
  sortDirection: SortDirection;
  onSort: (column: SortColumn) => void;
}) {
  const active = column === sortColumn;
  const Icon = !active ? ChevronsUpDown : sortDirection === "asc" ? ChevronUp : ChevronDown;
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      className={cn(
        "flex items-center gap-0.5 transition-colors hover:text-foreground",
        active && "text-foreground",
      )}
    >
      {label}
      <Icon className={cn("size-3", !active && "text-muted-foreground/50")} />
    </button>
  );
}

/**
 * Column legend -- rendered once by PlayerBoard, above the tier sections, not
 * per-row. Not sticky itself: PlayerBoard wraps this together with the
 * position filter in one shared `sticky top-0` container so both scroll as a
 * single unit -- two independent `sticky top-0` elements stacked in normal
 * flow would both pin to the same offset and overlap instead of stacking.
 *
 * Every column but STATUS is a sort button -- PlayerBoard owns the actual
 * sort state/comparator and passes it down, so this stays a pure display +
 * click-forwarding component.
 */
export function PlayerRowHeader({
  sortColumn,
  sortDirection,
  onSort,
}: {
  sortColumn: SortColumn;
  sortDirection: SortDirection;
  onSort: (column: SortColumn) => void;
}) {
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
      {SORTABLE_COLUMNS.map(({ key, label }) => (
        <SortableColumnHeader
          key={key}
          column={key}
          label={label}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSort={onSort}
        />
      ))}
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
 * from the last 1-2 real seasons (scoring.ts) -- null ("--") only for a
 * rookie or anyone else with no history in the lookback window (DST/K
 * included, now that both have real formulas -- see scoring.ts). PROJ is
 * `projectedPoints`: Sleeper's own season-total forward-looking projection
 * for the configured scoring type -- unlike PPG, an actual third-party
 * projection, not a historical average; display-only, never fed into
 * VORP/valueScore/tiering (see StaticPlayerRecord.projectedPoints' doc
 * comment, types.ts).
 *
 * No per-row tier badge -- tier is signaled by PlayerBoard's section
 * grouping/header, per PRD.md's UI layout ("the tier boundary itself is the
 * layout signal, not a cell value"). Repeating it per row would be clutter.
 */
export function PlayerRow({
  player,
  onSelect,
  highlightLabel = null,
  disabled = false,
}: {
  player: Player;
  /** Reserved for Phase 2/3 (mark drafted / make a pick) -- unused in the stateless Cheat Sheet. */
  onSelect?: (player: Player) => void;
  /**
   * "Best value" / "Best at need" / "Best value & need" -- Live Draft only
   * (PlayerBoard computes this from `getRecommendations`'s output; Cheat
   * Sheet has no pick/roster context for it to mean anything, so it stays
   * null there). Persistent, not a hover state -- distinct from the
   * existing hover border so a recommended row still reads as recommended
   * whether or not the cursor happens to be over it.
   */
  highlightLabel?: string | null;
  /**
   * No room left anywhere on the relevant team for `player.position` --
   * named slot, FLEX, and bench are all full (see RosterPanel's
   * `blockedPositions`). The row becomes inert (no click/keyboard handler)
   * and shows "Roster full" instead of being clickable -- previously
   * nothing prevented drafting more players to a position than the roster
   * actually had room for.
   */
  disabled?: boolean;
}) {
  const clickable = onSelect !== undefined && !disabled;

  return (
    <div
      role={clickable ? "button" : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-disabled={disabled || undefined}
      onClick={clickable ? () => onSelect(player) : undefined}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") onSelect(player);
            }
          : undefined
      }
      className={cn(
        "rounded-base border-l-2 border-transparent row-padding text-body-sm leading-body-sm",
        // Border is always rendered (transparent when idle) so it never
        // shifts row width on hover -- same fixed-box-model reasoning as the
        // grid template itself. Color only, no scale/shadow: DESIGN.md's
        // Motion section treats the grid as scanned, not admired.
        clickable &&
          "cursor-pointer transition-colors duration-150 ease-out hover:border-primary hover:bg-accent/70",
        highlightLabel && "border-primary bg-primary/10",
        disabled && "opacity-50",
      )}
    >
      {/* Desktop: the fixed 7-column grid (see ROW_GRID_COLUMNS's comment). */}
      <div className={ROW_GRID_COLUMNS}>
        <span className="text-muted-foreground">{player.position}</span>
        <span className="flex min-w-0 items-center row-inline-gap">
          <span className="truncate font-body-sm">{player.name}</span>
          {highlightLabel && (
            <Badge
              variant="outline"
              className="shrink-0 border-primary text-primary"
              tooltip={HIGHLIGHT_LABEL_TOOLTIPS[highlightLabel]}
            >
              {highlightLabel}
            </Badge>
          )}
          {disabled && (
            <Badge variant="destructive" className="shrink-0" tooltip={ROSTER_FULL_TOOLTIP}>
              Roster full
            </Badge>
          )}
        </span>
        <span className="text-muted-foreground">{formatDecimal(player.pointsPerGame)}</span>
        <span className="text-muted-foreground">{formatDecimal(player.projectedPoints)}</span>
        <span className="text-muted-foreground">{formatDecimal(player.adpValue)}</span>
        <span className="text-muted-foreground">{player.team}</span>
        <span className="text-muted-foreground">
          {player.byeWeek !== null ? `Bye ${player.byeWeek}` : "--"}
        </span>
        {player.injuryStatus ? (
          <Badge
            variant="destructive"
            className="w-fit"
            tooltip={injuryStatusTooltip(player.injuryStatus)}
          >
            {player.injuryStatus}
          </Badge>
        ) : (
          <span />
        )}
      </div>

      {/*
       * Mobile: stacked card standing in for the same seven fields --
       * position + name + highlight badge on their own line (room to breathe
       * since there's no column to keep them aligned with), the remaining
       * four numeric/text fields collapsed into one muted summary line, and
       * the injury badge floated to the far right of the top line where a
       * thumb-scanning eye lands first.
       */}
      <div className="flex flex-col gap-1 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center row-inline-gap">
            <span className="text-muted-foreground">{player.position}</span>
            <span className="truncate font-body-sm">{player.name}</span>
          </span>
          {player.injuryStatus && (
            <Badge
              variant="destructive"
              className="w-fit shrink-0"
              tooltip={injuryStatusTooltip(player.injuryStatus)}
            >
              {player.injuryStatus}
            </Badge>
          )}
        </div>
        {highlightLabel && (
          <Badge
            variant="outline"
            className="w-fit shrink-0 border-primary text-primary"
            tooltip={HIGHLIGHT_LABEL_TOOLTIPS[highlightLabel]}
          >
            {highlightLabel}
          </Badge>
        )}
        {disabled && (
          <Badge variant="destructive" className="w-fit shrink-0" tooltip={ROSTER_FULL_TOOLTIP}>
            Roster full
          </Badge>
        )}
        <span className="text-muted-foreground">
          PPG {formatDecimal(player.pointsPerGame)} &middot; PROJ{" "}
          {formatDecimal(player.projectedPoints)} &middot; ADP {formatDecimal(player.adpValue)}{" "}
          &middot; {player.team}
          {player.byeWeek !== null && <> &middot; Bye {player.byeWeek}</>}
        </span>
      </div>
    </div>
  );
}
