import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";
import { AppShell } from "@/layouts/AppShell";
import { AnalysisResultsPage } from "@/pages/AnalysisResultsPage";
import { ConsumerImpactPage } from "@/pages/ConsumerImpactPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { HistoryPage } from "@/pages/HistoryPage";
import { NewAnalysisPage } from "@/pages/NewAnalysisPage";
import { ProjectsPage } from "@/pages/ProjectsPage";
import { SettingsPage } from "@/pages/SettingsPage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppShell>
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/analyses/new" element={<NewAnalysisPage />} />
            <Route path="/results" element={<AnalysisResultsPage />} />
            <Route path="/results/:analysisId" element={<AnalysisResultsPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/consumers" element={<ConsumerImpactPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AppShell>
      </BrowserRouter>
      <Toaster
        theme="dark"
        position="bottom-right"
        richColors
        closeButton
      />
    </QueryClientProvider>
  );
}

export default App;
