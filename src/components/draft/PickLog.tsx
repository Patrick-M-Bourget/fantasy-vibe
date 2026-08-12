import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { pickNumberToRound } from "@/lib/draftState";
import type { DraftPick, Player } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * One line of the pick log -- "1.03  (you)  -> CeeDee Lamb", per PRD.md's
 * wireframe. Originally built for Mock Draft only; extracted here so Live
 * Draft can reuse it unchanged -- undoing a pick had no visible on-screen
 * reference for what was actually being undone, since Live Draft never
 * rendered a pick history at all.
 */
function PickLogEntry({
  pick,
  teamCount,
  yourTeamSlot,
  playerName,
}: {
  pick: DraftPick;
  teamCount: number;
  yourTeamSlot: number;
  playerName: string;
}) {
  const round = pickNumberToRound(pick.pickNumber, teamCount);
  const positionInRound = pick.pickNumber - (round - 1) * teamCount;
  const isYou = pick.teamSlot === yourTeamSlot;

  return (
    <div className="flex items-baseline header-gap text-body-sm leading-body-sm">
      <span className="w-12 shrink-0 text-muted-foreground">
        {round}.{String(positionInRound).padStart(2, "0")}
      </span>
      <span className={cn("w-20 shrink-0 truncate", isYou && "font-label-md text-primary")}>
        {isYou ? "(you)" : `Team ${pick.teamSlot}`}
      </span>
      <span className="min-w-0 truncate">&rarr; {playerName}</span>
    </div>
  );
}

/** Reused unchanged by Live Draft and Mock Draft -- one implementation of "show every pick in order," not two parallel copies. */
export function PickLog({
  picks,
  teamCount,
  yourTeamSlot,
  playerById,
  emptyMessage,
}: {
  picks: DraftPick[];
  teamCount: number;
  yourTeamSlot: number;
  playerById: Map<string, Player>;
  emptyMessage: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pick Log</CardTitle>
      </CardHeader>
      <CardContent className="max-h-96 space-y-1 overflow-y-auto">
        {picks.length === 0 ? (
          <p className="text-body-sm leading-body-sm text-muted-foreground">{emptyMessage}</p>
        ) : (
          picks.map((pick) => (
            <PickLogEntry
              key={pick.pickNumber}
              pick={pick}
              teamCount={teamCount}
              yourTeamSlot={yourTeamSlot}
              playerName={playerById.get(pick.playerId)?.name ?? pick.playerId}
            />
          ))
        )}
      </CardContent>
    </Card>
  );
}
