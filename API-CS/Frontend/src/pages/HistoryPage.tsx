import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  History,
  PlusCircle,
  Search,
} from "lucide-react";
import { HistoricalTrendsLineChart } from "@/components/analytics/AnalysisCharts";
import { AiStatusBadge } from "@/components/StatusBadges";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/StateViews";
import { useAnalysesList } from "@/hooks/useAnalyses";
import { useDemoMode } from "@/hooks/useDemoMode";
import { formatDateTime } from "@/utils/formatters";
import type { AnalysisAiStatus } from "@/types/analysis";

export function HistoryPage() {
  const { demoMode } = useDemoMode();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [compatFilter, setCompatFilter] = useState<"ALL" | "BREAKING" | "COMPATIBLE">("ALL");
  const [aiFilter, setAiFilter] = useState<"ALL" | AnalysisAiStatus>("ALL");

  const { data, isLoading, isError, error, refetch } = useAnalysesList(page, 20, demoMode);

  const items = data?.items ?? [];
  const pagination = data?.pagination;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (q) {
        const matchesTitle = item.newSpecification.title.toLowerCase().includes(q);
        const matchesOldTitle = item.oldSpecification.title.toLowerCase().includes(q);
        const matchesId = item.analysisId.toLowerCase().includes(q);
        const matchesVersion =
          item.newSpecification.version.toLowerCase().includes(q) ||
          item.oldSpecification.version.toLowerCase().includes(q);
        if (!matchesTitle && !matchesOldTitle && !matchesId && !matchesVersion) {
          return false;
        }
      }
      if (compatFilter === "BREAKING" && item.summary.compatibility.breakingChanges === 0) {
        return false;
      }
      if (compatFilter === "COMPATIBLE" && item.summary.compatibility.breakingChanges > 0) {
        return false;
      }
      if (aiFilter !== "ALL" && item.aiStatus !== aiFilter) {
        return false;
      }
      return true;
    });
  }, [items, search, compatFilter, aiFilter]);

  return (
    <div className="space-y-6">
      <HistoricalTrendsLineChart analyses={items} isDemo={demoMode} />

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Analysis History</CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Search and filter persisted contract analyses.
            </p>
          </div>
          <Link to="/analyses/new">
            <Button size="sm">
              <PlusCircle className="h-4 w-4" />
              New Analysis
            </Button>
          </Link>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Search & Filters */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by API title, version, or analysis ID..."
                aria-label="Search analyses"
                className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={compatFilter}
                onChange={(e) =>
                  setCompatFilter(e.target.value as "ALL" | "BREAKING" | "COMPATIBLE")
                }
                aria-label="Filter by compatibility status"
                className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground"
              >
                <option value="ALL">All Statuses</option>
                <option value="BREAKING">Breaking Detected</option>
                <option value="COMPATIBLE">Compatible Only</option>
              </select>

              <select
                value={aiFilter}
                onChange={(e) =>
                  setAiFilter(e.target.value as "ALL" | AnalysisAiStatus)
                }
                aria-label="Filter by AI status"
                className="h-9 rounded-md border border-input bg-background px-3 text-xs text-foreground"
              >
                <option value="ALL">All AI States</option>
                <option value="GENERATED">AI Generated</option>
                <option value="DISABLED">AI Disabled</option>
                <option value="UNAVAILABLE">AI Unavailable</option>
                <option value="FAILED">AI Failed</option>
              </select>
            </div>
          </div>

          {isError && !demoMode ? (
            <ErrorState
              message={error instanceof Error ? error.message : "Failed to load analysis history."}
              onRetry={() => void refetch()}
            />
          ) : isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : filteredItems.length === 0 ? (
            <EmptyState
              icon={<History className="h-5 w-5" />}
              title="No matching analyses"
              description={
                items.length === 0
                  ? "No persisted analyses exist yet. Run a new analysis to populate history."
                  : "Try adjusting your search query or filters."
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/60 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">API & Version</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Breaking</th>
                    <th className="px-3 py-2.5 font-medium">Affected Consumers</th>
                    <th className="px-3 py-2.5 font-medium">AI Status</th>
                    <th className="px-3 py-2.5 font-medium">Date Created</th>
                    <th className="px-3 py-2.5 text-right font-medium">Report</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredItems.map((item) => {
                    const breaking = item.summary.compatibility.breakingChanges;
                    const affected =
                      item.summary.consumerImpact.directlyImpacted +
                      item.summary.consumerImpact.possiblyImpacted;
                    return (
                      <tr key={item.analysisId} className="hover:bg-accent/40">
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-foreground">
                            {item.newSpecification.title}
                          </div>
                          <div className="font-mono text-[11px] text-muted-foreground">
                            v{item.oldSpecification.version} → v{item.newSpecification.version} ·{" "}
                            {item.analysisId.slice(0, 10)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          {breaking > 0 ? (
                            <Badge variant="destructive">Breaking</Badge>
                          ) : (
                            <Badge variant="success">
                              <CheckCircle2 className="h-3 w-3" />
                              Compatible
                            </Badge>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold text-red-400">
                          {breaking}
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          {affected} / {item.summary.consumerImpact.totalConsumers}
                        </td>
                        <td className="px-3 py-2.5">
                          <AiStatusBadge status={item.aiStatus} />
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {formatDateTime(item.createdAt)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Link to={`/results/${item.analysisId}`}>
                            <Button variant="outline" size="sm">
                              Open Report
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
