import { Link } from "react-router-dom";
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  FileDiff,
  PlusCircle,
  ShieldCheck,
  Users,
} from "lucide-react";
import { HistoricalTrendsLineChart } from "@/components/analytics/AnalysisCharts";
import { AiStatusBadge } from "@/components/StatusBadges";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/StateViews";
import { useAnalysesList, useBackendHealth } from "@/hooks/useAnalyses";
import { useDemoMode } from "@/hooks/useDemoMode";
import { DEMO_ANALYSIS_ID } from "@/services/demoAdapter";
import { formatDateTime } from "@/utils/formatters";

export function DashboardPage() {
  const { demoMode, setDemoMode } = useDemoMode();
  const { data, isLoading, isError, error, refetch } = useAnalysesList(1, 20, demoMode);
  const { data: health } = useBackendHealth();

  const items = data?.items ?? [];
  const totalAnalyses = data?.pagination.total ?? items.length;
  const totalBreaking = items.reduce(
    (sum, item) => sum + item.summary.compatibility.breakingChanges,
    0,
  );
  const totalDirectConsumers = items.reduce(
    (sum, item) => sum + item.summary.consumerImpact.directlyImpacted,
    0,
  );

  return (
    <div className="space-y-6">
      {/* Top Action Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            API Contract Sentinel Workspace
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Compare OpenAPI specifications, evaluate deterministic breaking changes, and map consumer impact before release.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Link to="/analyses/new">
            <Button size="sm">
              <PlusCircle className="h-4 w-4" />
              New Analysis
            </Button>
          </Link>
          {items[0] ? (
            <Link to={`/results/${items[0].analysisId}`}>
              <Button variant="outline" size="sm">
                Latest Report
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDemoMode(true)}
            >
              Preview Demo Report
            </Button>
          )}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              {demoMode ? "Demo Analyses" : "Saved Analyses"}
            </CardTitle>
            <FileDiff className="h-4 w-4 text-primary" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-7 w-16" />
            ) : (
              <div className="text-2xl font-bold font-mono">{totalAnalyses}</div>
            )}
            <p className="mt-1 text-[11px] text-muted-foreground">
              {demoMode ? "Isolated fixture dataset" : "Persisted in MongoDB"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Breaking Changes
            </CardTitle>
            <AlertOctagon className="h-4 w-4 text-red-400" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-7 w-16" />
            ) : (
              <div className="text-2xl font-bold font-mono text-red-400">
                {totalBreaking}
              </div>
            )}
            <p className="mt-1 text-[11px] text-muted-foreground">
              Across recent {items.length} analyses
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Direct Consumer Impacts
            </CardTitle>
            <Users className="h-4 w-4 text-amber-400" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-7 w-16" />
            ) : (
              <div className="text-2xl font-bold font-mono text-amber-300">
                {totalDirectConsumers}
              </div>
            )}
            <p className="mt-1 text-[11px] text-muted-foreground">
              Consumers with matched findings
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Backend Health
            </CardTitle>
            <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2">
              <span className="text-lg font-semibold">
                {health?.success ? "Connected" : health?.server?.status === "available" ? "Degraded" : "Offline"}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Database: {health?.database?.status ?? "unknown"}
            </p>
          </CardContent>
        </Card>
      </div>

      {isError && !demoMode ? (
        <ErrorState
          title="Could not fetch analyses from backend"
          message={
            error instanceof Error
              ? error.message
              : "Ensure the backend server is running on port 5000."
          }
          onRetry={() => void refetch()}
        />
      ) : null}

      {/* Historical Trends (strictly real persisted analyses) */}
      <HistoricalTrendsLineChart analyses={items} isDemo={demoMode} />

      {/* Recent Analyses */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Recent Analyses</CardTitle>
            <CardDescription>
              Latest contract comparisons and compatibility summaries.
            </CardDescription>
          </div>
          <Link to="/history">
            <Button variant="ghost" size="sm">
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              title="No analyses found"
              description="Run your first OpenAPI contract comparison to inspect breaking changes and consumer impact, or open the isolated Demo Fixture."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link to="/analyses/new">
                    <Button size="sm">Run First Analysis</Button>
                  </Link>
                  <Link to={`/results/${DEMO_ANALYSIS_ID}`}>
                    <Button variant="outline" size="sm">
                      Open Demo Report
                    </Button>
                  </Link>
                </div>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/60 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">API Specification</th>
                    <th className="px-3 py-2.5 font-medium">Compatibility</th>
                    <th className="px-3 py-2.5 font-medium">Consumers</th>
                    <th className="px-3 py-2.5 font-medium">AI Status</th>
                    <th className="px-3 py-2.5 font-medium">Created</th>
                    <th className="px-3 py-2.5 text-right font-medium">Report</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.slice(0, 6).map((item) => {
                    const hasBreaking = item.summary.compatibility.breakingChanges > 0;
                    return (
                      <tr key={item.analysisId} className="hover:bg-accent/40">
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-foreground">
                            {item.newSpecification.title}
                          </div>
                          <div className="font-mono text-[11px] text-muted-foreground">
                            v{item.oldSpecification.version} → v{item.newSpecification.version}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          {hasBreaking ? (
                            <Badge variant="destructive">
                              {item.summary.compatibility.breakingChanges} breaking
                            </Badge>
                          ) : (
                            <Badge variant="success">
                              <CheckCircle2 className="h-3 w-3" />
                              Compatible
                            </Badge>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono">
                          {item.summary.consumerImpact.directlyImpacted} direct /{" "}
                          {item.summary.consumerImpact.totalConsumers} total
                        </td>
                        <td className="px-3 py-2.5">
                          <AiStatusBadge status={item.aiStatus} />
                        </td>
                        <td className="px-3 py-2.5 text-muted-foreground">
                          {formatDateTime(item.createdAt)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Link to={`/results/${item.analysisId}`}>
                            <Button variant="ghost" size="sm">
                              Inspect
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
        </CardContent>
      </Card>
    </div>
  );
}
