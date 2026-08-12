import { DraftConfigForm } from "@/components/draft/DraftConfigForm";
import { PageHeader } from "@/components/shell/PageHeader";

export function ConfigPage() {
  return (
    <PageHeader
      title="Config"
      description="Draft settings drive the Cheat Sheet, Live Draft, and Mock Draft views. Team count and pick slot lock once a live draft has picks."
    >
      <DraftConfigForm />
    </PageHeader>
  );
}
