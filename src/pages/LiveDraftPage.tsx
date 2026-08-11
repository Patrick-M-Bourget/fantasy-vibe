import { Link } from "react-router-dom";
import { LiveDraftBoard } from "@/components/draft/LiveDraftBoard";
import { hasSavedDraftConfig } from "@/lib/draftConfig";

export function LiveDraftPage() {
  // Same "no config set yet" inline prompt pattern as CheatSheetPage -- see
  // PRD.md's UI layout: navigation is never blocked, defaults still apply.
  const configured = hasSavedDraftConfig();

  return (
    <div>
      <h1 className="text-display-lg leading-display-lg font-display-lg">Live Draft</h1>
      {!configured && (
        <p className="mt-2 text-body-sm leading-body-sm text-muted-foreground">
          Using default draft settings (12 teams, PPR).{" "}
          <Link to="/config" className="text-primary underline-offset-2 hover:underline">
            Set up your real draft in Config
          </Link>
          .
        </p>
      )}
      <div className="mt-6">
        <LiveDraftBoard />
      </div>
    </div>
  );
}
