import { Link } from "react-router-dom";
import { CheatSheet } from "@/components/draft/CheatSheet";
import { PageHeader } from "@/components/shell/PageHeader";
import { hasSavedDraftConfig } from "@/lib/draftConfig";

export function CheatSheetPage() {
  // PRD.md's UI layout: "no config set yet -> any mode view shows an inline
  // prompt to open Config rather than blocking navigation." Defaults still
  // apply either way (12 teams/PPR), this is just letting the user know.
  const configured = hasSavedDraftConfig();

  return (
    <PageHeader
      title="Cheat Sheet"
      description={
        !configured && (
          <>
            Using default draft settings (12 teams, PPR).{" "}
            <Link to="/config" className="text-primary underline-offset-2 hover:underline">
              Set up your real draft in Config
            </Link>
            .
          </>
        )
      }
    >
      <CheatSheet />
    </PageHeader>
  );
}
