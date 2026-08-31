import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { useDraftConfig } from "@/lib/draftConfig";
import { hasLiveDraftPicks } from "@/lib/draftState";
import {
  getCachedSleeperPlayerStatus,
  getSleeperPlayerCache,
  refreshSleeperPlayerCache,
} from "@/lib/sleeper";
import type {
  RecommendationSettings,
  RefreshDataMeta,
  RosterSlots,
  ScoringType,
  SleeperPlayerCache,
} from "@/lib/types";

/**
 * FR1.1 -- single-page draft config form (not a wizard): team count, pick
 * slot, scoring type always visible; roster construction collapsed by
 * default. Also surfaces FR1.5's two data-freshness lines.
 */

const TEAM_COUNT_OPTIONS = Array.from({ length: 7 }, (_, i) => i + 8); // 8..14

const SCORING_OPTIONS: { value: ScoringType; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "half-ppr", label: "Half-PPR" },
  { value: "ppr", label: "PPR" },
];

const ROSTER_SLOT_FIELDS: { key: keyof RosterSlots; label: string }[] = [
  { key: "QB", label: "QB" },
  { key: "RB", label: "RB" },
  { key: "WR", label: "WR" },
  { key: "TE", label: "TE" },
  { key: "FLEX", label: "FLEX" },
  { key: "DST", label: "DST" },
  { key: "K", label: "K" },
  { key: "BENCH", label: "Bench" },
];

/**
 * Loaded via `import.meta.glob` rather than a static `import` so this page
 * doesn't crash -- or fail typecheck -- if `refresh-data.ts` (built
 * concurrently by a different agent) hasn't produced `src/data/meta.json`
 * yet. Zero matches resolves to an empty object either way, at both dev and
 * build time, so there's nothing to catch.
 */
const metaModules = import.meta.glob("../../data/meta.json", { eager: true }) as Record<
  string,
  { default: RefreshDataMeta }
>;
const generatedMeta: RefreshDataMeta | null = Object.values(metaModules)[0]?.default ?? null;

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}

export function DraftConfigForm() {
  const [config, setConfig] = useDraftConfig();
  // FR2.5: teamCount/pickSlot lock as soon as the live draft has picks --
  // changing either mid-draft would silently mis-attribute every pick made
  // so far. scoringType stays editable always. Read once per mount, same as
  // hasSavedDraftConfig's usage elsewhere -- this form isn't mounted while a
  // live draft is actively adding picks on another page.
  const liveDraftLocked = hasLiveDraftPicks();
  const [rosterOpen, setRosterOpen] = useState(false);
  const [sleeperCache, setSleeperCache] = useState<SleeperPlayerCache | null>(() =>
    getCachedSleeperPlayerStatus(),
  );
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  // Runs the app's normal "fetch only if missing/stale" check on mount --
  // matches the manual dev-server verification in IMPLEMENTATION_PLAN.md
  // ("load twice in a row -> second load reads from localStorage").
  useEffect(() => {
    let cancelled = false;
    getSleeperPlayerCache()
      .then((cache) => {
        if (!cancelled) setSleeperCache(cache);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRefreshError(err instanceof Error ? err.message : "Failed to load player status.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTeamCountChange = useCallback(
    (value: string) => {
      const teamCount = Number.parseInt(value, 10);
      setConfig({
        ...config,
        teamCount,
        // Keep pick slot valid live as team count shrinks below it.
        pickSlot: Math.min(config.pickSlot, teamCount),
      });
    },
    [config, setConfig],
  );

  const handlePickSlotChange = useCallback(
    (value: string) => {
      setConfig({ ...config, pickSlot: Number.parseInt(value, 10) });
    },
    [config, setConfig],
  );

  const handleScoringTypeChange = useCallback(
    (value: string) => {
      setConfig({ ...config, scoringType: value as ScoringType });
    },
    [config, setConfig],
  );

  const handleRoundsChange = useCallback(
    (value: string) => {
      const parsed = Number.parseInt(value, 10);
      const rounds = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
      setConfig({ ...config, rounds });
    },
    [config, setConfig],
  );

  const handleRosterSlotChange = useCallback(
    (key: keyof RosterSlots, value: string) => {
      const parsed = Number.parseInt(value, 10);
      const count = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
      setConfig({ ...config, rosterSlots: { ...config.rosterSlots, [key]: count } });
    },
    [config, setConfig],
  );

  const handleRecommendationSettingChange = useCallback(
    <K extends keyof RecommendationSettings>(key: K, value: RecommendationSettings[K]) => {
      setConfig({
        ...config,
        recommendationSettings: { ...config.recommendationSettings, [key]: value },
      });
    },
    [config, setConfig],
  );

  const handleRefreshNow = useCallback(() => {
    setRefreshing(true);
    setRefreshError(null);
    refreshSleeperPlayerCache()
      .then((cache) => setSleeperCache(cache))
      .catch((err: unknown) => {
        setRefreshError(err instanceof Error ? err.message : "Refresh failed.");
      })
      .finally(() => setRefreshing(false));
  }, []);

  const pickSlotOptions = Array.from({ length: config.teamCount }, (_, i) => i + 1);

  return (
    <div className="max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Draft settings</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="grid inline-gap">
              <Label htmlFor="team-count">Number of teams</Label>
              <Select
                value={String(config.teamCount)}
                onValueChange={handleTeamCountChange}
                disabled={liveDraftLocked}
              >
                <SelectTrigger id="team-count" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TEAM_COUNT_OPTIONS.map((count) => (
                    <SelectItem key={count} value={String(count)}>
                      {count}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid inline-gap">
              <Label htmlFor="pick-slot">Your pick slot</Label>
              <Select
                value={String(config.pickSlot)}
                onValueChange={handlePickSlotChange}
                disabled={liveDraftLocked}
              >
                <SelectTrigger id="pick-slot" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pickSlotOptions.map((slot) => (
                    <SelectItem key={slot} value={String(slot)}>
                      {slot}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid inline-gap">
              <Label htmlFor="scoring-type">Scoring type</Label>
              <Select value={config.scoringType} onValueChange={handleScoringTypeChange}>
                <SelectTrigger id="scoring-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCORING_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid inline-gap">
              <Label htmlFor="rounds">Number of rounds</Label>
              <Input
                id="rounds"
                type="number"
                min={1}
                value={config.rounds}
                onChange={(e) => handleRoundsChange(e.target.value)}
              />
            </div>
          </div>

          <p className="text-body-sm leading-body-sm text-muted-foreground">
            How many rounds this draft actually runs -- ends the draft (and shows a full roster
            summary) after {config.teamCount * config.rounds} total picks, independent of the
            roster targets below. A real draft with fewer rounds than a full roster is expected --
            rosters just end up partially filled.
          </p>

          {liveDraftLocked && (
            <p className="text-body-sm leading-body-sm text-muted-foreground">
              Team count and pick slot are locked once your live draft has picks -- changing them
              would break which picks are yours.
            </p>
          )}

          <Separator />

          <div>
            <Button
              type="button"
              variant="ghost"
              className="h-auto px-0 text-label-md leading-label-md tracking-label-md font-label-md"
              onClick={() => setRosterOpen((open) => !open)}
              aria-expanded={rosterOpen}
            >
              {rosterOpen ? <ChevronUp /> : <ChevronDown />}
              Roster construction
            </Button>

            {rosterOpen && (
              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {ROSTER_SLOT_FIELDS.map(({ key, label }) => (
                  <div key={key} className="grid inline-gap">
                    <Label htmlFor={`roster-${key}`}>{label}</Label>
                    <Input
                      id={`roster-${key}`}
                      type="number"
                      min={0}
                      value={config.rosterSlots[key]}
                      onChange={(e) => handleRosterSlotChange(key, e.target.value)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <p className="text-body-sm leading-body-sm text-muted-foreground">
            Changes save automatically.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recommendations</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <p className="text-body-sm leading-body-sm text-muted-foreground">
            Personal to your own "Recommended" panel in Live Draft and Mock Draft --
            bot opponents in Mock Draft aren't affected, since they represent other
            real drafters who don't share your preferences.
          </p>

          <div className="flex items-center justify-between header-gap">
            <div className="space-y-0.5">
              <Label htmlFor="exclude-qb">Don&apos;t recommend QBs</Label>
              <p className="text-body-sm leading-body-sm text-muted-foreground">
                I&apos;ll pick my quarterback myself -- exclude QB from both recommendation lines.
              </p>
            </div>
            <Switch
              id="exclude-qb"
              checked={config.recommendationSettings.excludeQB}
              onCheckedChange={(checked) => handleRecommendationSettingChange("excludeQB", checked)}
            />
          </div>

          <div className="flex items-center justify-between header-gap">
            <div className="space-y-0.5">
              <Label htmlFor="exclude-dst">Don&apos;t recommend defenses</Label>
              <p className="text-body-sm leading-body-sm text-muted-foreground">
                Exclude DST from both recommendation lines entirely.
              </p>
            </div>
            <Switch
              id="exclude-dst"
              checked={config.recommendationSettings.excludeDST}
              onCheckedChange={(checked) => handleRecommendationSettingChange("excludeDST", checked)}
            />
          </div>

          <div className="grid inline-gap max-w-64">
            <Label htmlFor="kicker-min-round">Don&apos;t recommend a kicker before round</Label>
            <Input
              id="kicker-min-round"
              type="number"
              min={1}
              value={config.recommendationSettings.kickerMinRound}
              onChange={(e) => {
                const parsed = Number.parseInt(e.target.value, 10);
                const kickerMinRound = Number.isFinite(parsed) && parsed >= 1 ? parsed : 1;
                handleRecommendationSettingChange("kickerMinRound", kickerMinRound);
              }}
            />
            <p className="text-body-sm leading-body-sm text-muted-foreground">
              A kicker only shows up as "Best at need" once the draft reaches this round --
              replaces the usual "wait until the roster has no room left" rule for kickers
              specifically.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Data freshness</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-body-sm leading-body-sm">
            Rankings data generated:{" "}
            {generatedMeta ? (
              formatTimestamp(generatedMeta.generatedAt)
            ) : (
              <span className="text-muted-foreground">
                Not yet generated -- run <code>npm run refresh-data</code>
              </span>
            )}
          </p>
          <div className="flex flex-wrap items-center gap-2 text-body-sm leading-body-sm">
            <span>
              Player status synced:{" "}
              {sleeperCache ? (
                formatTimestamp(sleeperCache.fetchedAt)
              ) : (
                <span className="text-muted-foreground">Not yet synced</span>
              )}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefreshNow}
              disabled={refreshing}
            >
              {refreshing ? "Refreshing..." : "Refresh now"}
            </Button>
          </div>
          {refreshError && (
            <p className="text-body-sm leading-body-sm text-destructive">{refreshError}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
