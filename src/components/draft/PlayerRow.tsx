import { Badge } from "@/components/ui/badge";
import type { Player } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * One player row -- built here in Phase 1 (FR1.4), reused unchanged by every
 * later phase (Live Draft's board, Mock Draft's your-turn board). Shows a
 * bare injury-status badge whenever `injuryStatus` is non-null -- one tag,
 * not a rich card (see PRD.md's Non-goals: the badge is a data-integrity
 * safeguard, not the start of the deferred rich-card backlog item).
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
        "flex items-center gap-3 rounded-base px-3 py-2 text-body-sm leading-body-sm",
        clickable && "cursor-pointer hover:bg-accent",
      )}
    >
      <span className="w-8 shrink-0 text-muted-foreground">{player.position}</span>
      <span className="min-w-0 flex-1 truncate font-body-sm">{player.name}</span>
      <span className="w-10 shrink-0 text-muted-foreground">{player.team}</span>
      <span className="w-16 shrink-0 text-muted-foreground">
        {player.byeWeek !== null ? `Bye ${player.byeWeek}` : "--"}
      </span>
      {player.injuryStatus && (
        <Badge variant="destructive" className="shrink-0">
          {player.injuryStatus}
        </Badge>
      )}
    </div>
  );
}
