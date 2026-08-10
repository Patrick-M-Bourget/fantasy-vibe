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
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-display-lg leading-display-lg font-display-lg">Component Library</h1>
        <p className="mt-2 text-body-md leading-body-md text-muted-foreground">
          Dev-only gallery of every shared component. Domain components (PlayerBoard, RosterPanel,
          RecommendationPanel, TierBadge) get their own section here starting in Phase 1.
        </p>
      </div>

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

      <GallerySection title="Tier badges (DESIGN.md color ramp)">
        {/* Literal class strings only -- Tailwind v4 tree-shakes @theme vars
            that no scanned class ever references, so an interpolated
            `var(--color-tier-${tier})` silently drops the variable entirely. */}
        <span className="rounded-base bg-tier-1 px-2 py-0.5 text-label-sm leading-label-sm font-label-sm tracking-label-sm text-background">
          TIER 1
        </span>
        <span className="rounded-base bg-tier-2 px-2 py-0.5 text-label-sm leading-label-sm font-label-sm tracking-label-sm text-background">
          TIER 2
        </span>
        <span className="rounded-base bg-tier-3 px-2 py-0.5 text-label-sm leading-label-sm font-label-sm tracking-label-sm text-background">
          TIER 3
        </span>
        <span className="rounded-base bg-tier-4 px-2 py-0.5 text-label-sm leading-label-sm font-label-sm tracking-label-sm text-background">
          TIER 4
        </span>
        <span className="rounded-base bg-tier-5 px-2 py-0.5 text-label-sm leading-label-sm font-label-sm tracking-label-sm text-foreground">
          TIER 5
        </span>
        <span className="rounded-base bg-tier-6 px-2 py-0.5 text-label-sm leading-label-sm font-label-sm tracking-label-sm text-foreground">
          TIER 6
        </span>
      </GallerySection>
    </div>
  );
}
