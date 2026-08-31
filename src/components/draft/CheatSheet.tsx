import { useEffect, useMemo, useState } from "react";
import { PlayerBoard } from "@/components/draft/PlayerBoard";
import { useDraftConfig } from "@/lib/draftConfig";
import { usePlayerNotes } from "@/lib/playerNotes";
import { usePlayerRatings } from "@/lib/playerRatings";
import { getSleeperPlayerCache } from "@/lib/sleeper";
import { buildRankings } from "@/lib/rankings";
import { staticPlayers } from "@/lib/staticPlayers";
import type { SleeperPlayerStatus } from "@/lib/types";

/**
 * Thin Phase 1 composition of PlayerBoard alone (FR1.4): loads the static
 * ranking data + live Sleeper status, runs them through rankings.ts, renders
 * the board. Stateless beyond config -- recomputes instantly on scoring-type
 * change since `config` is a dependency of the ranking memo.
 */
export function CheatSheet() {
  const [config] = useDraftConfig();
  const [statuses, setStatuses] = useState<SleeperPlayerStatus[]>([]);
  const { notes, setNote } = usePlayerNotes();
  const { ratings, setRating } = usePlayerRatings();

  useEffect(() => {
    let cancelled = false;
    getSleeperPlayerCache()
      .then((cache) => {
        if (!cancelled) setStatuses(cache.players);
      })
      .catch(() => {
        // Sleeper enrichment (live team/injury status) is a nice-to-have overlay
        // on top of the static ranking data -- if it fails, the cheat sheet still
        // renders correctly from players.json alone, just without that overlay.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const players = useMemo(() => buildRankings(staticPlayers, config, statuses), [config, statuses]);

  if (staticPlayers.length === 0) {
    return (
      <p className="text-body-sm leading-body-sm text-muted-foreground">
        No ranking data yet -- run <code>npm run refresh-data</code> and reload.
      </p>
    );
  }

  return (
    <PlayerBoard
      players={players}
      notes={notes}
      onNoteChange={setNote}
      ratings={ratings}
      onRatingChange={setRating}
    />
  );
}
