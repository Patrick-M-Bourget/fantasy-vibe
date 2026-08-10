import { Route, Routes } from "react-router-dom";
import { AppShell } from "@/components/shell/AppShell";
import { LibraryView } from "@/components/library/LibraryView";
import { CheatSheetPage } from "@/pages/CheatSheetPage";
import { LiveDraftPage } from "@/pages/LiveDraftPage";
import { MockDraftPage } from "@/pages/MockDraftPage";
import { ConfigPage } from "@/pages/ConfigPage";

function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<CheatSheetPage />} />
        <Route path="/live" element={<LiveDraftPage />} />
        <Route path="/mock" element={<MockDraftPage />} />
        <Route path="/config" element={<ConfigPage />} />
        {/* Dev-only, not in the sidebar -- see LibraryView. */}
        <Route path="/components" element={<LibraryView />} />
      </Routes>
    </AppShell>
  );
}

export default App;
