import { Link } from "react-router-dom";
import { Users, ArrowRight } from "lucide-react";
import {
  AffectedConsumersRankingChart,
  ConsumerImpactDonutChart,
} from "@/components/analytics/AnalysisCharts";
import { ImpactLevelBadge } from "@/components/StatusBadges";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/StateViews";
import { useAnalysesList, useAnalysisDetail } from "@/hooks/useAnalyses";
import { useDemoMode } from "@/hooks/useDemoMode";

export function ConsumerImpactPage() {
  const { demoMode } = useDemoMode();
  const listQuery = useAnalysesList(1, 1, demoMode);
  const latestId = listQuery.data?.items[0]?.analysisId;
  const detailQuery = useAnalysisDetail(latestId, demoMode);

  if (listQuery.isLoading || detailQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (listQuery.isError || detailQuery.isError) {
    return (
      <ErrorState
        message="Unable to load consumer impact data from the latest analysis."
        onRetry={() => {
          void listQuery.refetch();
          void detailQuery.refetch();
        }}
      />
    );
  }

  const analysis = detailQuery.data;
  if (!analysis) {
    return (
      <EmptyState
        icon={<Users className="h-5 w-5" />}
        title="No consumer impact data available"
        description="Run an analysis with consumer manifests to inspect downstream impact across FRONTEND, MOBILE, BACKEND, and EXTERNAL_PARTNER clients."
        action={
          <Link to="/analyses/new">
            <Button size="sm">Run New Analysis</Button>
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-base font-semibold">
            Consumer Impact — {analysis.newSpecification.title} v
            {analysis.newSpecification.version}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Showing consumer impact from latest analysis ({analysis.analysisId}).
          </p>
        </div>
        <Link to={`/results/${analysis.analysisId}`}>
          <Button variant="outline" size="sm">
            Full Analysis Report
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ConsumerImpactDonutChart summary={analysis.summary.consumerImpact} />
        <AffectedConsumersRankingChart
          impacts={analysis.consumerImpactReport.impacts}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registered Consumers ({analysis.consumerImpactReport.impacts.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {analysis.consumerImpactReport.impacts.length === 0 ? (
            <EmptyState
              title="No consumer manifests included"
              description="This analysis did not include any consumer dependency manifests."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-secondary/60 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Consumer</th>
                    <th className="px-3 py-2.5 font-medium">Impact Level</th>
                    <th className="px-3 py-2.5 font-medium">Affected Operations</th>
                    <th className="px-3 py-2.5 text-right font-medium">Findings</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {analysis.consumerImpactReport.impacts.map((c) => (
                    <tr key={c.consumerId} className="hover:bg-accent/40">
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{c.consumerName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {c.consumerId}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <ImpactLevelBadge level={c.impactLevel} />
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px]">
                        {c.affectedOperations.length > 0
                          ? c.affectedOperations
                              .map((op) => `${op.method} ${op.path}`)
                              .join(", ")
                          : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold">
                        {c.findingIds.length}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
