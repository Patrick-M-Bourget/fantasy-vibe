import { Link } from "react-router-dom";
import { CheatSheet } from "@/components/draft/CheatSheet";
import { hasSavedDraftConfig } from "@/lib/draftConfig";

export function CheatSheetPage() {
  // PRD.md's UI layout: "no config set yet -> any mode view shows an inline
  // prompt to open Config rather than blocking navigation." Defaults still
  // apply either way (12 teams/PPR), this is just letting the user know.
  const configured = hasSavedDraftConfig();

  return (
    <div>
      <h1 className="text-display-lg leading-display-lg font-display-lg">Cheat Sheet</h1>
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
        <CheatSheet />
      </div>
    </div>
  );
}
