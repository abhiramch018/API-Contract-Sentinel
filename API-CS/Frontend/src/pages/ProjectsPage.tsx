import { useMemo } from "react";
import { Link } from "react-router-dom";
import { FolderGit2, PlusCircle, ArrowRight } from "lucide-react";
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
import { useAnalysesList } from "@/hooks/useAnalyses";
import { useDemoMode } from "@/hooks/useDemoMode";
import { formatDateTime } from "@/utils/formatters";

export function ProjectsPage() {
  const { demoMode } = useDemoMode();
  const { data, isLoading, isError, error, refetch } = useAnalysesList(1, 50, demoMode);

  const projects = useMemo(() => {
    const map = new Map<
      string,
      {
        title: string;
        latestVersion: string;
        openapiVersion: string;
        analysisCount: number;
        latestAnalysisId: string;
        latestDate: string;
        breakingCount: number;
      }
    >();

    for (const item of data?.items ?? []) {
      const title = item.newSpecification.title || "Untitled API";
      const existing = map.get(title);
      if (!existing) {
        map.set(title, {
          title,
          latestVersion: item.newSpecification.version,
          openapiVersion: item.newSpecification.openapiVersion,
          analysisCount: 1,
          latestAnalysisId: item.analysisId,
          latestDate: item.createdAt,
          breakingCount: item.summary.compatibility.breakingChanges,
        });
      } else {
        existing.analysisCount += 1;
      }
    }

    return Array.from(map.values());
  }, [data]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-5 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">API Projects</h2>
            <Badge variant="outline">Derived from Analyses</Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            The backend currently persists individual analyses without a separate Projects resource. Projects below are grouped automatically by OpenAPI specification title.
          </p>
        </div>
        <Link to="/analyses/new">
          <Button size="sm">
            <PlusCircle className="h-4 w-4" />
            Analyze API
          </Button>
        </Link>
      </div>

      {isError && !demoMode ? (
        <ErrorState
          message={error instanceof Error ? error.message : "Failed to load analyses."}
          onRetry={() => void refetch()}
        />
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<FolderGit2 className="h-5 w-5" />}
          title="No API projects discovered yet"
          description="Run a contract analysis with your OpenAPI specifications to see your APIs grouped here."
          action={
            <Link to="/analyses/new">
              <Button size="sm">Create First Analysis</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((proj) => (
            <Card key={proj.title} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-base">{proj.title}</CardTitle>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    OAS {proj.openapiVersion}
                  </Badge>
                </div>
                <CardDescription>
                  Latest version: <span className="font-mono">v{proj.latestVersion}</span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-background/60 p-3 text-xs">
                  <div>
                    <div className="text-muted-foreground">Analyses</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold">
                      {proj.analysisCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-muted-foreground">Latest Breaking</div>
                    <div
                      className={`mt-0.5 font-mono text-sm font-semibold ${
                        proj.breakingCount > 0 ? "text-red-400" : "text-emerald-400"
                      }`}
                    >
                      {proj.breakingCount}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Updated {formatDateTime(proj.latestDate)}</span>
                  <Link to={`/results/${proj.latestAnalysisId}`}>
                    <Button variant="ghost" size="sm">
                      Latest
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
