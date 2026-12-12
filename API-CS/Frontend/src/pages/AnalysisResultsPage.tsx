import { useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertOctagon,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileDiff,
  FilterX,
  Search,
  ShieldAlert,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  AffectedConsumersRankingChart,
  BreakingChangesByCategoryChart,
  ConsumerImpactDonutChart,
  EndpointCategoryMatrix,
} from "@/components/analytics/AnalysisCharts";
import {
  ImpactLevelBadge,
  MethodBadge,
  RuleCodeBadge,
  SeverityBadge,
} from "@/components/StatusBadges";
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
import { useAnalysesList, useAnalysisDetail } from "@/hooks/useAnalyses";
import { useDemoMode } from "@/hooks/useDemoMode";
import { DEMO_ANALYSIS_ID } from "@/services/demoAdapter";
import {
  buildMarkdownReport,
  downloadTextFile,
  formatDateTime,
  formatJsonValue,
  formatRuleCode,
} from "@/utils/formatters";
import type {
  CompatibilityRuleCode,
  ConsumerImpactLevel,
  FindingExplanation,
} from "@/types/analysis";

export function AnalysisResultsPage() {
  const { analysisId: routeAnalysisId } = useParams<{ analysisId?: string }>();
  const { demoMode } = useDemoMode();

  // If no :analysisId in route, resolve the latest available analysis
  const listQuery = useAnalysesList(1, 1, demoMode);
  const resolvedId = routeAnalysisId ?? listQuery.data?.items[0]?.analysisId;

  const {
    data: analysis,
    isLoading,
    isError,
    error,
    refetch,
  } = useAnalysisDetail(resolvedId, demoMode);

  // Interactive filter states
  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"ALL" | "BREAKING" | "NON_BREAKING">("ALL");
  const [categoryFilter, setCategoryFilter] = useState<CompatibilityRuleCode | "ALL">("ALL");
  const [endpointFilter, setEndpointFilter] = useState<string>("ALL");
  const [consumerFilterId, setConsumerFilterId] = useState<string>("ALL");
  const [impactLevelFilter, setImpactLevelFilter] = useState<ConsumerImpactLevel | "ALL">("ALL");
  const [expandedFindings, setExpandedFindings] = useState<Record<string, boolean>>({});

  const findingsRef = useRef<HTMLDivElement>(null);
  const consumersRef = useRef<HTMLDivElement>(null);

  const toggleFinding = (id: string) => {
    setExpandedFindings((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const clearFilters = () => {
    setSearch("");
    setSeverityFilter("ALL");
    setCategoryFilter("ALL");
    setEndpointFilter("ALL");
    setConsumerFilterId("ALL");
    setImpactLevelFilter("ALL");
  };

  const hasActiveFilters =
    search.trim() !== "" ||
    severityFilter !== "ALL" ||
    categoryFilter !== "ALL" ||
    endpointFilter !== "ALL" ||
    consumerFilterId !== "ALL" ||
    impactLevelFilter !== "ALL";

  const selectedConsumer = useMemo(
    () =>
      analysis?.consumerImpactReport.impacts.find(
        (c) => c.consumerId === consumerFilterId,
      ),
    [analysis, consumerFilterId],
  );
  const explanationsByFindingId = useMemo(
    () => new Map((analysis?.findingExplanations ?? []).map((item) => [item.findingId, item])),
    [analysis],
  );

  const filteredFindings = useMemo(() => {
    if (!analysis) return [];
    const q = search.trim().toLowerCase();
    return analysis.compatibilityReport.findings.filter((f) => {
      if (severityFilter !== "ALL" && f.severity !== severityFilter) return false;
      if (categoryFilter !== "ALL" && f.code !== categoryFilter) return false;
      if (endpointFilter !== "ALL") {
        const ep = `${f.method ? f.method.toUpperCase() + " " : ""}${f.path}`;
        if (ep !== endpointFilter) return false;
      }
      if (selectedConsumer && !selectedConsumer.findingIds.includes(f.id)) {
        return false;
      }
      if (q) {
        const haystack = [
          f.id,
          f.code,
          f.path,
          f.method ?? "",
          f.description,
          f.propertyPath ?? "",
          f.parameterName ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [analysis, search, severityFilter, categoryFilter, endpointFilter, selectedConsumer]);

  const filteredConsumers = useMemo(() => {
    if (!analysis) return [];
    return analysis.consumerImpactReport.impacts.filter((c) => {
      if (impactLevelFilter !== "ALL" && c.impactLevel !== impactLevelFilter) {
        return false;
      }
      if (consumerFilterId !== "ALL" && c.consumerId !== consumerFilterId) {
        return false;
      }
      return true;
    });
  }, [analysis, impactLevelFilter, consumerFilterId]);

  if (!routeAnalysisId && listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      </div>
    );
  }

  if (!resolvedId) {
    return (
      <EmptyState
        icon={<FileDiff className="h-5 w-5" />}
        title="No analysis selected"
        description="Run a new OpenAPI contract analysis or open the isolated Demo Fixture to explore the Analysis Results dashboard."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link to="/analyses/new">
              <Button size="sm">Run New Analysis</Button>
            </Link>
            <Link to={`/results/${DEMO_ANALYSIS_ID}`}>
              <Button variant="outline" size="sm">
                Open Demo Fixture
              </Button>
            </Link>
          </div>
        }
      />
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    );
  }

  if (isError || !analysis) {
    return (
      <ErrorState
        title="Unable to load analysis report"
        message={
          error instanceof Error
            ? error.message
            : "The requested analysis could not be retrieved."
        }
        onRetry={() => void refetch()}
      />
    );
  }

  const breakingCount = analysis.summary.compatibility.breakingChanges;
  const isCompatible = breakingCount === 0;
  const ruleCodesPresent = Array.from(
    new Set(analysis.compatibilityReport.findings.map((f) => f.code)),
  );

  return (
    <div className="space-y-6">
      {/* Report Header & Export Actions */}
      <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-card p-5 lg:flex-row lg:items-center">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight">
              {analysis.newSpecification.title}
            </h2>
            <Badge variant="secondary" className="font-mono">
              v{analysis.oldSpecification.version} → v{analysis.newSpecification.version}
            </Badge>
            {analysis.isDemo && <Badge variant="warning">DEMO FIXTURE</Badge>}
            {isCompatible ? (
              <Badge variant="success">
                <CheckCircle2 className="h-3 w-3" />
                Backward Compatible
              </Badge>
            ) : (
              <Badge variant="destructive">
                <ShieldAlert className="h-3 w-3" />
                Breaking Changes Detected
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Analysis ID: <code className="font-mono">{analysis.analysisId}</code> · Created{" "}
            {formatDateTime(analysis.createdAt)} · OpenAPI{" "}
            {analysis.newSpecification.openapiVersion}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              downloadTextFile(
                `analysis-${analysis.analysisId}.json`,
                JSON.stringify(analysis, null, 2),
                "application/json",
              );
              toast.success("Exported JSON analysis report.");
            }}
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              downloadTextFile(
                `analysis-${analysis.analysisId}.md`,
                buildMarkdownReport(analysis),
                "text/markdown",
              );
              toast.success("Exported Markdown report.");
            }}
          >
            <Download className="h-3.5 w-3.5" />
            Export Markdown
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Compatibility Status
            </CardTitle>
            {isCompatible ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            ) : (
              <AlertOctagon className="h-4 w-4 text-red-400" />
            )}
          </CardHeader>
          <CardContent>
            <div
              className={`text-xl font-bold ${
                isCompatible ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {isCompatible ? "Compatible" : "Breaking"}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {analysis.summary.compatibility.totalFindings} total findings (
              {analysis.summary.compatibility.nonBreakingChanges} non-breaking)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Breaking Findings
            </CardTitle>
            <ShieldAlert className="h-4 w-4 text-red-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-red-400">
              {breakingCount}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Paths: {analysis.oldSpecification.pathCount} →{" "}
              {analysis.newSpecification.pathCount} · Ops:{" "}
              {analysis.oldSpecification.operationCount} →{" "}
              {analysis.newSpecification.operationCount}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Consumer Impact
            </CardTitle>
            <Users className="h-4 w-4 text-amber-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-amber-300">
              {analysis.summary.consumerImpact.directlyImpacted}
              <span className="text-sm font-normal text-muted-foreground">
                {" "}
                / {analysis.summary.consumerImpact.totalConsumers}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {analysis.summary.consumerImpact.possiblyImpacted} possible ·{" "}
              {analysis.summary.consumerImpact.noKnownImpact} unaffected
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Deterministic Explanations
            </CardTitle>
            <BookOpen className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold font-mono text-primary">
              {analysis.findingExplanations.length}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {analysis.findingExplanations.length === 0
                ? "No findings require explanation"
                : "Rule-based details for detected findings"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Interactive Recharts Analytics Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        <BreakingChangesByCategoryChart
          findings={analysis.compatibilityReport.findings}
          selectedCategory={categoryFilter}
          onSelectCategory={(code) => {
            setCategoryFilter((prev) => (prev === code ? "ALL" : code));
            findingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
        <ConsumerImpactDonutChart
          summary={analysis.summary.consumerImpact}
          selectedLevel={impactLevelFilter}
          onSelectLevel={(level) => {
            setImpactLevelFilter((prev) => (prev === level ? "ALL" : level));
            consumersRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
        <AffectedConsumersRankingChart
          impacts={analysis.consumerImpactReport.impacts}
          onSelectConsumer={(consumerId) => {
            setConsumerFilterId((prev) => (prev === consumerId ? "ALL" : consumerId));
            findingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
      </div>

      {/* Endpoint x Change Category Matrix */}
      <EndpointCategoryMatrix
        findings={analysis.compatibilityReport.findings}
        onSelectCell={(endpoint, code) => {
          setEndpointFilter(endpoint);
          setCategoryFilter(code);
          findingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
      />

      {/* Deterministic Findings & Diff Explorer */}
      <div ref={findingsRef} className="scroll-mt-20">
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle>Problem Analysis & Finding Details</CardTitle>
                <Badge variant="outline" className="font-mono">
                  {filteredFindings.length} / {analysis.compatibilityReport.findings.length}
                </Badge>
              </div>
              <CardDescription className="mt-1">
                Expand any finding to inspect its old-vs-new specification diff and location metadata.
              </CardDescription>
            </div>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <FilterX className="h-3.5 w-3.5" />
                Clear Filters
              </Button>
            )}
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by path, property, rule code, or description..."
                  aria-label="Filter findings"
                  className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={severityFilter}
                  onChange={(e) =>
                    setSeverityFilter(e.target.value as "ALL" | "BREAKING" | "NON_BREAKING")
                  }
                  aria-label="Filter by severity"
                  className="h-9 rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="ALL">All Severities</option>
                  <option value="BREAKING">Breaking Only</option>
                  <option value="NON_BREAKING">Non-Breaking Only</option>
                </select>

                <select
                  value={categoryFilter}
                  onChange={(e) =>
                    setCategoryFilter(e.target.value as CompatibilityRuleCode | "ALL")
                  }
                  aria-label="Filter by rule category"
                  className="h-9 rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="ALL">All Categories</option>
                  {ruleCodesPresent.map((code) => (
                    <option key={code} value={code}>
                      {formatRuleCode(code)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedConsumer && (
              <div className="flex items-center justify-between rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-xs">
                <span>
                  Filtered by consumer:{" "}
                  <strong className="text-foreground">{selectedConsumer.consumerName}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setConsumerFilterId("ALL")}
                  className="text-primary underline"
                >
                  Reset
                </button>
              </div>
            )}

            {filteredFindings.length === 0 ? (
              <EmptyState
                title="No matching findings"
                description={
                  analysis.compatibilityReport.findings.length === 0
                    ? "Zero compatibility issues were detected between the old and new specifications."
                    : "No findings match your active filters."
                }
              />
            ) : (
              <div className="space-y-2.5">
                {filteredFindings.map((finding) => {
                  const isOpen = Boolean(expandedFindings[finding.id]);
                  const explanation = explanationsByFindingId.get(finding.id);
                  return (
                    <div
                      key={finding.id}
                      className="rounded-md border border-border bg-background/60 transition-colors"
                    >
                      <button
                        type="button"
                        onClick={() => toggleFinding(finding.id)}
                        aria-expanded={isOpen}
                        className="flex w-full items-start justify-between gap-3 p-3.5 text-left hover:bg-accent/40"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <SeverityBadge severity={finding.severity} />
                            <RuleCodeBadge code={finding.code} />
                            <MethodBadge method={finding.method} />
                            <code className="font-mono text-xs text-foreground">
                              {finding.path}
                            </code>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {finding.description}
                          </p>
                        </div>
                        <span className="mt-0.5 shrink-0 text-muted-foreground">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="border-t border-border bg-card/40 p-4 space-y-4">
                          {explanation ? (
                            <FindingExplanationDetails explanation={explanation} />
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              Deterministic explanation metadata is unavailable for this stored finding.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Consumer Impact Breakdown */}
      <div ref={consumersRef} className="scroll-mt-20">
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Consumer Impact Breakdown</CardTitle>
              <CardDescription>
                Matched dependencies and affected operations per registered consumer.
              </CardDescription>
            </div>
            <select
              value={impactLevelFilter}
              onChange={(e) =>
                setImpactLevelFilter(e.target.value as ConsumerImpactLevel | "ALL")
              }
              aria-label="Filter consumers by impact level"
              className="h-9 rounded-md border border-input bg-background px-3 text-xs"
            >
              <option value="ALL">All Impact Levels</option>
              <option value="DIRECT_IMPACT">Direct Impact</option>
              <option value="POSSIBLE_IMPACT">Possible Impact</option>
              <option value="NO_KNOWN_IMPACT">No Known Impact</option>
            </select>
          </CardHeader>
          <CardContent>
            {filteredConsumers.length === 0 ? (
              <EmptyState
                title="No consumer impacts to display"
                description="No consumer manifests matched the active filter or none were provided for this analysis."
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredConsumers.map((consumer) => (
                  <div
                    key={consumer.consumerId}
                    className="rounded-md border border-border bg-background/60 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">{consumer.consumerName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {consumer.consumerId}
                        </div>
                      </div>
                      <ImpactLevelBadge level={consumer.impactLevel} />
                    </div>

                    {consumer.affectedOperations.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {consumer.affectedOperations.map((op) => (
                          <span
                            key={`${op.method}-${op.path}`}
                            className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 font-mono text-[11px]"
                          >
                            <span className="font-semibold text-primary">{op.method}</span>
                            <span>{op.path}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {consumer.explanations.length > 0 && (
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        {consumer.explanations.map((exp, i) => (
                          <li key={i}>• {exp}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

    </div>
  );
}

function FindingExplanationDetails({
  explanation,
}: {
  explanation: FindingExplanation;
}) {
  const { changeLocation } = explanation;
  return (
    <>
      <section className="space-y-1">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
          Problem Summary
        </h4>
        <p className="text-sm text-muted-foreground">{explanation.problemSummary}</p>
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
          Change Location
        </h4>
        <div className="flex flex-wrap gap-2 text-xs">
          {changeLocation.endpoint && (
            <span className="rounded border border-border bg-background px-2 py-1 font-mono">
              {changeLocation.endpoint}
            </span>
          )}
          {changeLocation.openApiPath && (
            <span className="rounded border border-border bg-background px-2 py-1">
              OpenAPI path: <code className="font-mono">{changeLocation.openApiPath}</code>
            </span>
          )}
          {changeLocation.schema && (
            <span className="rounded border border-border bg-background px-2 py-1">
              {changeLocation.schema}
            </span>
          )}
          {changeLocation.property && (
            <span className="rounded border border-border bg-background px-2 py-1">
              Property: <code className="font-mono">{changeLocation.property}</code>
            </span>
          )}
          {changeLocation.parameterName && (
            <span className="rounded border border-border bg-background px-2 py-1">
              Parameter: <code className="font-mono">{changeLocation.parameterName}</code>
              {changeLocation.parameterIn ? ` (${changeLocation.parameterIn})` : ""}
            </span>
          )}
          {changeLocation.responseStatusCode && (
            <span className="rounded border border-border bg-background px-2 py-1">
              Status: <code className="font-mono">{changeLocation.responseStatusCode}</code>
            </span>
          )}
          {changeLocation.mediaType && (
            <span className="rounded border border-border bg-background px-2 py-1">
              Media type: <code className="font-mono">{changeLocation.mediaType}</code>
            </span>
          )}
        </div>
        {changeLocation.approximate ? (
          <div className="rounded border border-amber-500/25 bg-amber-950/10 px-3 py-2 text-xs text-amber-200">
            Exact JSON Pointer unavailable; showing the operation-level location.
          </div>
        ) : (changeLocation.oldJsonPointer || changeLocation.newJsonPointer || changeLocation.jsonPointer) && (
          <details className="rounded border border-border bg-background/60 px-3 py-2 text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">
              Technical location (JSON Pointer)
            </summary>
            {changeLocation.oldJsonPointer && (
              <div className="mt-2">
                <span className="text-muted-foreground">Before: </span>
                <code className="break-all font-mono text-foreground">
                  {changeLocation.oldJsonPointer}
                </code>
              </div>
            )}
            {changeLocation.newJsonPointer && (
              <div className="mt-1">
                <span className="text-muted-foreground">After: </span>
                <code className="break-all font-mono text-foreground">
                  {changeLocation.newJsonPointer}
                </code>
              </div>
            )}
            {!changeLocation.oldJsonPointer && !changeLocation.newJsonPointer && changeLocation.jsonPointer && (
              <code className="mt-2 block break-all font-mono text-foreground">
                {changeLocation.jsonPointer}
              </code>
            )}
            <span className="mt-1 block text-muted-foreground">
              Finding ID: <code>{explanation.findingId}</code>
            </span>
          </details>
        )}
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
          Before vs. After
        </h4>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-md border border-red-500/25 bg-red-950/15 p-3">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-red-300">
              Before
            </div>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-red-100/90">
              {explanation.before.available
                ? formatJsonValue(explanation.before.value)
                : "Not recorded in finding metadata"}
            </pre>
          </div>
          <div className="rounded-md border border-emerald-500/25 bg-emerald-950/15 p-3">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
              After
            </div>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-emerald-100/90">
              {explanation.after.available
                ? formatJsonValue(explanation.after.value)
                : "Not recorded in finding metadata"}
            </pre>
          </div>
        </div>
      </section>

      <section className="space-y-1">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
          Why This Matters
        </h4>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {explanation.whyItMatters}
        </p>
      </section>

      <section className="space-y-1">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
          Potential Impact
        </h4>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {explanation.potentialImpact}
        </p>
      </section>

      <section className="space-y-1 rounded-md border border-primary/25 bg-primary/5 p-3">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-foreground">
          Recommended Action
        </h4>
        <p className="text-xs leading-relaxed text-foreground/90">
          {explanation.recommendedAction}
        </p>
      </section>

      <section className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Rule Reference
        </h4>
        <Badge variant="secondary" className="font-mono">
          {explanation.ruleReference.id}
        </Badge>
        <SeverityBadge severity={explanation.ruleReference.classification} />
      </section>
    </>
  );
}
