import { useState } from "react";
import { ChevronDown, ChevronsUpDown, ChevronUp, Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Player } from "@/lib/types";
import { cn } from "@/lib/utils";

/** The subset of columns a user can sort by -- STATUS and NOTES (folded into the PLAYER cell, not its own track) have no natural order, so both are excluded. */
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
 *
 * STAR is the leftmost column (before POS) -- a personal rating is the kind
 * of thing scanned first, same reasoning as favorite-star conventions in
 * other list UIs (inbox, spreadsheets). 4rem comfortably fits four small
 * star buttons plus their own click padding.
 *
 * NOTES has no track of its own -- it's rendered INSIDE the PLAYER cell's
 * own flex row, immediately after the name/badges (see `PlayerRow`'s
 * render below). A separate fixed-width column (tried first) put NOTES a
 * whole track-width away from the actual rendered name text, since PLAYER
 * is `minmax(0,1fr)` and stretches to fill all leftover space regardless
 * of how short the name is -- "next to the name" only holds if NOTES
 * shares the name's own cell rather than sitting in a fixed position after
 * PLAYER's track ends.
 */
const ROW_GRID_COLUMNS =
  "hidden md:grid md:grid-cols-[4rem_2.5rem_minmax(0,1fr)_3rem_3.5rem_3rem_3rem_3.5rem_6.5rem] md:items-center md:justify-items-start md:row-column-gap";

/** One decimal place, "--" for null -- shared by the ADP and PPG columns. */
function formatDecimal(value: number | null): string {
  return value !== null ? value.toFixed(1) : "--";
}

/**
 * Pure, exported for direct unit testing (PlayerRow.test.ts) rather than a
 * DOM-render test -- matches this repo's existing "test logic as plain
 * functions" convention (see PlayerBoard.test.ts, rankings.test.ts).
 * `URLSearchParams` (not manual string concatenation) handles the actual
 * encoding -- spaces become `+` (matching the literal URL shape this
 * feature was requested with), and anything else that needs escaping in a
 * real name (an apostrophe, a period) is escaped correctly rather than
 * silently breaking the query.
 */
export function googleFantasyTipsUrl(playerName: string): string {
  const params = new URLSearchParams({ q: `google fantasy football tips for ${playerName}` });
  return `https://www.google.com/search?${params.toString()}`;
}

/**
 * The player's name, as a real `<a target="_blank">` (not a JS-only
 * `onClick`/`window.open` handler) so browser-native behavior -- middle-
 * click, Ctrl/Cmd-click, right-click "open in new tab" -- all work exactly
 * as they would on any other link, and it stays reachable/activatable by
 * keyboard. Hover-only affordance (color + underline), matching NOTES' and
 * STAR's existing "plain until hovered" pattern rather than adding a
 * persistent icon to every row.
 *
 * Shared between the desktop grid and mobile stacked card below, rather
 * than duplicating this markup in both places.
 *
 * Both `onClick` and `onKeyDown` call `stopPropagation()` -- same reason as
 * `NotesCell`/`StarRating`: `PlayerRow`'s own wrapping div is a "mark as
 * drafted" click/Enter/Space target in Live/Mock Draft, and without this,
 * opening the link (or activating it via keyboard) would also fire that
 * handler on the row underneath it.
 */
function PlayerNameLink({ name, className }: { name: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a
          href={googleFantasyTipsUrl(name)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className={cn(
            "min-w-0 truncate font-body-sm transition-colors hover:text-primary hover:underline",
            className,
          )}
        >
          {name}
        </a>
      </TooltipTrigger>
      <TooltipContent>Search fantasy football tips for {name}</TooltipContent>
    </Tooltip>
  );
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
      {/* STAR has no natural order (a personal rating, not a ranking signal)
          -- a plain label, same as STATUS below. */}
      <span>STAR</span>
      <SortableColumnHeader
        column="POS"
        label="POS"
        sortColumn={sortColumn}
        sortDirection={sortDirection}
        onSort={onSort}
      />
      {/* NOTES has no track of its own (see ROW_GRID_COLUMNS' doc comment)
          -- its label rides along in the PLAYER header cell, same as its
          value rides along in every row's PLAYER cell. w-full/min-w-0 here
          for the exact same reason as the row's own PLAYER cell (see its
          comment): without them this header cell isn't clamped to the 1fr
          track at all under `justify-items-start`, and at a narrow enough
          width it overflows into PPG's column instead of truncating. */}
      <span className="flex w-full min-w-0 items-center row-inline-gap">
        <SortableColumnHeader
          column="PLAYER"
          label="PLAYER"
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSort={onSort}
        />
        <span className="min-w-0 truncate text-muted-foreground/70">NOTES</span>
      </span>
      {SORTABLE_COLUMNS.filter(({ key }) => key !== "POS" && key !== "PLAYER").map(
        ({ key, label }) => (
          <SortableColumnHeader
            key={key}
            column={key}
            label={label}
            sortColumn={sortColumn}
            sortDirection={sortDirection}
            onSort={onSort}
          />
        ),
      )}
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
 *
 * NOTES is user-authored freeform text (`playerNotes.ts`), not derived from
 * any data source -- editable identically in all three modes (Cheat Sheet,
 * Live Draft, Mock Draft all pass the same `usePlayerNotes()`-backed
 * `note`/`onNoteChange`), unlike `highlightLabel`/`disabled`/`onSelect`
 * which are Live/Mock-only or vary by mode. See `NotesCell` below for the
 * click-to-edit behavior itself.
 *
 * STAR is a 1-4 click-to-rate widget (`playerRatings.ts`), same "shared
 * across all three modes" contract as NOTES -- one rating per player, not
 * derived from ranking, never fed back into it. See `StarRating` below.
 *
 * PLAYER's name itself is a link -- clicking it opens a Google search for
 * fantasy football tips on that player in a new tab, same "everywhere, same
 * behavior" contract as NOTES/STAR. See `PlayerNameLink` below.
 */
const STAR_COUNT = 4;

/**
 * The STAR column's click-to-rate widget -- four small `Star` buttons, filled
 * up to the current rating. Purely a personal annotation, like NOTES (see
 * `playerRatings.ts`'s doc comment): never fed into ranking. Clicking star N
 * sets the rating to N; clicking the star that's already the current rating
 * clears it back to 0 (unrated) instead of getting stuck at 1 once set --
 * the only way to un-rate a player without a separate "clear" control.
 *
 * Every click calls `stopPropagation()`, same reason as `NotesCell` --
 * `PlayerRow`'s own wrapping div is a "mark as drafted" click target in Live/
 * Mock Draft.
 */
function StarRating({
  playerId,
  rating,
  onRatingChange,
  className,
}: {
  playerId: string;
  rating: number;
  onRatingChange: (playerId: string, rating: number) => void;
  className?: string;
}) {
  return (
    <span className={cn("flex items-center gap-0.5", className)}>
      {Array.from({ length: STAR_COUNT }, (_, i) => i + 1).map((value) => {
        const filled = value <= rating;
        return (
          <button
            key={value}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRatingChange(playerId, rating === value ? 0 : value);
            }}
            aria-label={`Rate ${value} star${value === 1 ? "" : "s"} for this player`}
            aria-pressed={filled}
            className="text-muted-foreground transition-colors hover:text-primary"
          >
            <Star className={cn("size-3.5", filled && "fill-current text-primary")} />
          </button>
        );
      })}
    </span>
  );
}

/**
 * The NOTES column's click-to-edit cell -- local `editing`/`draft` state
 * only (the actual saved value lives in `playerNotes.ts`'s localStorage-
 * backed hook, one level up; this component never owns it). Idle: a plain
 * button showing the current note, truncated, or a muted "+ Note" prompt
 * when there isn't one. Editing: swaps for an `Input`, autofocused with the
 * current note pre-filled -- Enter or blur commits, Escape reverts to the
 * last-saved value without saving.
 *
 * Every interaction here calls `stopPropagation()` -- `PlayerRow`'s own
 * wrapping `div` is itself a click/Enter/Space-activated "mark as drafted"
 * target in Live Draft/Mock Draft (see `PlayerRow`'s `onClick`/`onKeyDown`
 * below); without stopping propagation, starting an edit, clicking into the
 * input, or typing a space in a note would also fire that handler.
 */
function NotesCell({
  playerId,
  note,
  onNoteChange,
  className,
}: {
  playerId: string;
  note: string;
  onNoteChange: (playerId: string, note: string) => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note);

  const commit = () => {
    onNoteChange(playerId, draft);
    setEditing(false);
  };

  if (editing) {
    return (
      <Input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") commit();
          if (e.key === "Escape") {
            setDraft(note);
            setEditing(false);
          }
        }}
        placeholder="Add a note..."
        aria-label={`Note for this player`}
        className={cn("h-6 px-1.5 py-0 text-body-sm", className)}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setDraft(note);
        setEditing(true);
      }}
      className={cn(
        // Base width is w-full so this still fills whatever `className`
        // doesn't override -- the mobile line passes `w-full` (fill the
        // stacked card), the desktop cell passes `flex-1` (claim whatever's
        // left in PLAYER's flex row, see that render site). min-w-0 is
        // required regardless of which wins: without it a long note
        // ignores its box and overflows instead of truncating.
        "w-full min-w-0 truncate text-left text-muted-foreground transition-colors hover:text-foreground",
        !note && "italic",
        className,
      )}
    >
      {note || "+ Note"}
    </button>
  );
}

export function PlayerRow({
  player,
  onSelect,
  highlightLabel = null,
  disabled = false,
  note,
  onNoteChange,
  rating,
  onRatingChange,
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
  /** This player's current note, "" if none -- always a required, always-current value (never stale local state), same as every other displayed field. */
  note: string;
  /** Persists a new note for `playerId` -- called on commit (Enter/blur), not on every keystroke. Trimming/clearing-on-empty is `usePlayerNotes`' job, not this component's. */
  onNoteChange: (playerId: string, note: string) => void;
  /** This player's current star rating, 0 if unrated -- same "required, always-current" contract as `note`. */
  rating: number;
  /** Persists a new rating for `playerId`, called on every star click (see `usePlayerRatings`' "0 clears" convention). */
  onRatingChange: (playerId: string, rating: number) => void;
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
        <StarRating playerId={player.id} rating={rating} onRatingChange={onRatingChange} />
        <span className="text-muted-foreground">{player.position}</span>
        {/*
         * w-full is required, not decorative -- ROW_GRID_COLUMNS'
         * `justify-items-start` (deliberate, for the badge/STATUS cells)
         * means a grid item defaults to sizing itself to its own CONTENT
         * rather than stretching to fill its track. Without an explicit
         * width, this cell (name + optional badges + NOTES, all sharing
         * one flex row) never gets clamped to the 1fr PLAYER track at all,
         * so `min-w-0`/`truncate` inside it have nothing to shrink against
         * and it overflows into ADP/TEAM's columns instead of truncating --
         * only visible on a long name sharing this cell with a badge, at a
         * narrow enough PLAYER track (Live/Mock Draft's two-column layout).
         * `width: 100%` here is relative to the grid AREA (the track), not
         * affected by justify-items, so it forces the real boundary this
         * cell was missing.
         */}
        <span className="flex w-full min-w-0 items-center row-inline-gap">
          <PlayerNameLink name={player.name} />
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
          {/*
           * Rendered here, inside PLAYER's own flex row, not as its own
           * grid track -- keeps NOTES visually anchored right next to the
           * name regardless of how short the name/badges are (see
           * ROW_GRID_COLUMNS' doc comment for why a separate track didn't
           * achieve that). `flex-1` (not a fixed width) lets it claim
           * whatever's left in this row after the name/badges -- the full
           * note shows whenever there's room, and it only truncates once
           * the row is genuinely tight (a long name, a badge, and/or the
           * window narrowing all eat into the same shared space). `min-w-0`
           * is what lets it actually shrink that far instead of forcing
           * `flex-1`'s content to overflow.
           */}
          <NotesCell
            playerId={player.id}
            note={note}
            onNoteChange={onNoteChange}
            className="flex-1 min-w-0"
          />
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
       * Mobile: stacked card standing in for the same eight fields --
       * position + name + highlight badge on their own line (room to breathe
       * since there's no column to keep them aligned with), the remaining
       * four numeric/text fields collapsed into one muted summary line, the
       * injury badge floated to the far right of the top line where a
       * thumb-scanning eye lands first, and NOTES on its own final line
       * (full width here, unlike the desktop grid's fixed 8rem column --
       * mobile has the room, and a note is exactly the kind of thing you'd
       * want to read/edit without a phone-width truncation fight).
       */}
      <div className="flex flex-col gap-1 md:hidden">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center row-inline-gap">
            <StarRating
              playerId={player.id}
              rating={rating}
              onRatingChange={onRatingChange}
              className="shrink-0"
            />
            <span className="text-muted-foreground">{player.position}</span>
            <PlayerNameLink name={player.name} />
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
        <NotesCell
          playerId={player.id}
          note={note}
          onNoteChange={onNoteChange}
          className="w-full"
        />
      </div>
    </div>
  );
}
