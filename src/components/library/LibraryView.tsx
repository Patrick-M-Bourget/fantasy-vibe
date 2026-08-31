import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DraftConfigForm } from "@/components/draft/DraftConfigForm";
import { DraftStatusPill } from "@/components/draft/DraftStatusPill";
import { TierBadge } from "@/components/draft/TierBadge";
import { PlayerRow, PlayerRowHeader } from "@/components/draft/PlayerRow";
import { PlayerBoard } from "@/components/draft/PlayerBoard";
import { PickLog } from "@/components/draft/PickLog";
import { RosterPanel } from "@/components/draft/RosterPanel";
import { getRecommendations, RecommendationPanel } from "@/components/draft/RecommendationPanel";
import { PageHeader } from "@/components/shell/PageHeader";
import {
  DEFAULT_RECOMMENDATION_SETTINGS,
  DEFAULT_ROSTER_SLOTS,
  type DraftConfig,
  type DraftPick,
  type Player,
} from "@/lib/types";

const GALLERY_CONFIG: DraftConfig = {
  teamCount: 12,
  pickSlot: 1,
  scoringType: "ppr",
  rosterSlots: DEFAULT_ROSTER_SLOTS,
  rounds: 15,
  recommendationSettings: DEFAULT_RECOMMENDATION_SETTINGS,
};

const GALLERY_PLAYERS: Player[] = [
  {
    id: "g1",
    name: "Ja'Marr Chase",
    position: "WR",
    team: "CIN",
    byeWeek: 10,
    injuryStatus: null,
    adpRank: 1,
    adpValue: 1.4,
    pointsPerGame: 22.1,
    projectedPoints: 320.4,
    vorp: 9.5,
    valueScore: -1,
    tier: 1,
  },
  {
    id: "g2",
    name: "Bijan Robinson",
    position: "RB",
    team: "ATL",
    byeWeek: 5,
    injuryStatus: null,
    adpRank: 2,
    adpValue: 1.9,
    pointsPerGame: 20.8,
    projectedPoints: 298.6,
    vorp: 9.1,
    valueScore: -2,
    tier: 1,
  },
  {
    id: "g3",
    name: "Justin Jefferson",
    position: "WR",
    team: "MIN",
    byeWeek: 6,
    injuryStatus: "Questionable",
    adpRank: 4,
    adpValue: 4.2,
    pointsPerGame: 19.2,
    projectedPoints: 271.3,
    vorp: 6.4,
    valueScore: -4,
    tier: 2,
  },
  {
    id: "g4",
    name: "Christian McCaffrey",
    position: "RB",
    team: "SF",
    byeWeek: 14,
    injuryStatus: "Out",
    adpRank: 5,
    adpValue: 5.5,
    pointsPerGame: 18.9,
    projectedPoints: 265.9,
    vorp: 6.1,
    valueScore: -5,
    tier: 2,
  },
];

const GALLERY_PICKS: DraftPick[] = [
  { pickNumber: 1, teamSlot: 1, playerId: "g1" },
  { pickNumber: 2, teamSlot: 2, playerId: "g2" },
];

/**
 * Living component gallery -- dev-only, served at /components (not in the sidebar).
 * Every file added to components/ui/ and components/draft/ gets a section here
 * before its phase is marked done (see DESIGN.md and .agent/instructions.md).
 */
function GallerySection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-headline-md leading-headline-md font-headline-md">{title}</h2>
      <div className="flex flex-wrap items-center gap-3 rounded-lg border p-4">{children}</div>
    </section>
  );
}

export function LibraryView() {
  // Local, non-persisted demo state -- deliberately NOT the real
  // usePlayerNotes() hook, since this gallery's fixture ids ("g1".."g4")
  // aren't real players and would otherwise write fake entries into the
  // real, shared playerNotes localStorage key.
  const [galleryNotes, setGalleryNotes] = useState<Record<string, string>>({});
  const setGalleryNote = (playerId: string, note: string) => {
    setGalleryNotes((prev) => {
      const trimmed = note.trim();
      const next = { ...prev };
      if (trimmed === "") delete next[playerId];
      else next[playerId] = trimmed;
      return next;
    });
  };

  // Same reasoning as galleryNotes above, for the STAR column -- deliberately
  // NOT usePlayerRatings(), so this gallery never writes fake "g1".."g4"
  // entries into the real, shared playerRatings localStorage key.
  const [galleryRatings, setGalleryRatings] = useState<Record<string, number>>({});
  const setGalleryRating = (playerId: string, rating: number) => {
    setGalleryRatings((prev) => {
      const next = { ...prev };
      if (rating < 1 || rating > 4) delete next[playerId];
      else next[playerId] = rating;
      return next;
    });
  };

  return (
    <PageHeader title="Component Library" description="Dev-only gallery of every shared component.">
      <div className="space-y-8">
        <GallerySection title="Button">
          <Button>Default</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="link">Link</Button>
        </GallerySection>

        <GallerySection title="Badge">
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="destructive">Destructive</Badge>
          <Badge variant="outline">Outline</Badge>
        </GallerySection>

        <GallerySection title="Card">
          <Card className="w-64">
            <CardHeader>
              <CardTitle>Card title</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-body-sm leading-body-sm text-muted-foreground">Card content.</p>
            </CardContent>
          </Card>
        </GallerySection>

        <GallerySection title="Input & Label">
          <div className="grid w-64 gap-1.5">
            <Label htmlFor="library-input">Player search</Label>
            <Input id="library-input" placeholder="Search players..." />
          </div>
        </GallerySection>

        <GallerySection title="Select">
          <Select defaultValue="ppr">
            <SelectTrigger className="w-48">
              <SelectValue placeholder="Scoring type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="standard">Standard</SelectItem>
              <SelectItem value="half-ppr">Half-PPR</SelectItem>
              <SelectItem value="ppr">PPR</SelectItem>
            </SelectContent>
          </Select>
        </GallerySection>

        <GallerySection title="Tabs">
          <Tabs defaultValue="all" className="w-full">
            <TabsList>
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="qb">QB</TabsTrigger>
              <TabsTrigger value="rb">RB</TabsTrigger>
              <TabsTrigger value="wr">WR</TabsTrigger>
            </TabsList>
            <TabsContent value="all" className="text-body-sm leading-body-sm text-muted-foreground">
              All positions.
            </TabsContent>
            <TabsContent value="qb" className="text-body-sm leading-body-sm text-muted-foreground">
              Quarterbacks.
            </TabsContent>
            <TabsContent value="rb" className="text-body-sm leading-body-sm text-muted-foreground">
              Running backs.
            </TabsContent>
            <TabsContent value="wr" className="text-body-sm leading-body-sm text-muted-foreground">
              Wide receivers.
            </TabsContent>
          </Tabs>
        </GallerySection>

        <GallerySection title="Separator">
          <div className="w-full">
            <p className="text-body-sm leading-body-sm">Above</p>
            <Separator className="my-2" />
            <p className="text-body-sm leading-body-sm">Below</p>
          </div>
        </GallerySection>

        <GallerySection title="TierBadge (DESIGN.md color ramp)">
          {([1, 2, 3, 4, 5, 6] as const).map((tier) => (
            <TierBadge key={tier} tier={tier} />
          ))}
        </GallerySection>

        <GallerySection title="PlayerRow (with PlayerRowHeader -- shared grid template keeps columns aligned regardless of whether a row has a STATUS badge)">
          <div className="w-full">
            <PlayerRowHeader sortColumn="PPG" sortDirection="desc" onSort={() => {}} />
            {GALLERY_PLAYERS.map((player) => (
              <PlayerRow
                key={player.id}
                player={player}
                note={galleryNotes[player.id] ?? ""}
                onNoteChange={setGalleryNote}
                rating={galleryRatings[player.id] ?? 0}
                onRatingChange={setGalleryRating}
              />
            ))}
          </div>
        </GallerySection>

        <GallerySection title="PlayerBoard (the one tiered-board implementation, reused by all 3 modes)">
          <div className="w-full">
            <PlayerBoard
              players={GALLERY_PLAYERS}
              notes={galleryNotes}
              onNoteChange={setGalleryNote}
              ratings={galleryRatings}
              onRatingChange={setGalleryRating}
            />
          </div>
        </GallerySection>

        <GallerySection title="RosterPanel (FR2.3, reused unchanged by Phase 3)">
          <div className="w-64">
            <RosterPanel
              players={GALLERY_PLAYERS}
              draftedIds={["g2"]}
              rosterSlots={GALLERY_CONFIG.rosterSlots}
            />
          </div>
        </GallerySection>

        <GallerySection title="RecommendationPanel (FR2.4, getRecommendations also called directly by Phase 3's bots)">
          <div className="w-64">
            <RecommendationPanel
              recommendations={getRecommendations(GALLERY_PLAYERS, ["g2"], ["g2"], GALLERY_CONFIG)}
            />
          </div>
        </GallerySection>

        <GallerySection title="DraftStatusPill (shared by Live Draft and Mock Draft's page headers)">
          <DraftStatusPill round={1} pick={1} onTheClock={2} isYourTurn={false} />
          <DraftStatusPill round={1} pick={2} onTheClock={1} isYourTurn={true} />
        </GallerySection>

        <GallerySection title="PickLog (shared by Live Draft's sidebar and Mock Draft's in-progress view)">
          <div className="w-full max-w-sm">
            <PickLog
              picks={GALLERY_PICKS}
              teamCount={GALLERY_CONFIG.teamCount}
              yourTeamSlot={1}
              playerById={new Map(GALLERY_PLAYERS.map((p) => [p.id, p]))}
              emptyMessage="No picks yet."
            />
          </div>
        </GallerySection>

        <GallerySection title="DraftConfigForm (FR1.1/1.5/1.6)">
          <DraftConfigForm />
        </GallerySection>
      </div>
    </PageHeader>
  );
}
