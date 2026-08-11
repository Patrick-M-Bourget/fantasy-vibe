import { DraftConfigForm } from "@/components/draft/DraftConfigForm";

export function ConfigPage() {
  return (
    <div>
      <h1 className="text-display-lg leading-display-lg font-display-lg">Config</h1>
      <p className="mt-2 text-body-md leading-body-md text-muted-foreground">
        Draft settings drive the Cheat Sheet, Live Draft, and Mock Draft views. Team count and pick
        slot lock once a live draft has picks.
      </p>
      <div className="mt-6">
        <DraftConfigForm />
      </div>
    </div>
  );
}
