import { MockDraftSimulator } from "@/components/draft/MockDraftSimulator";

export function MockDraftPage() {
  return (
    <div>
      <h1 className="text-display-lg leading-display-lg font-display-lg">Mock Draft</h1>
      <div className="mt-6">
        <MockDraftSimulator />
      </div>
    </div>
  );
}
