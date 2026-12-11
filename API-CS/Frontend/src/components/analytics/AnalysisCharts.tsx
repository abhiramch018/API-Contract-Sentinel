import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Table2, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import { formatRuleCode, formatShortDate } from "@/utils/formatters";
import type {
  AnalysisListItem,
  CompatibilityFinding,
  CompatibilityRuleCode,
  ConsumerImpact,
  ConsumerImpactLevel,
  ConsumerImpactReport,
} from "@/types/analysis";

const TOOLTIP_STYLE = {
  backgroundColor: "#0f172a",
  borderColor: "#334155",
  borderRadius: "8px",
  fontSize: "12px",
  color: "#f8fafc",
};

interface ChartHeaderProps {
  title: string;
  description: string;
  showTable: boolean;
  onToggleTable: () => void;
}

function ChartHeader({
  title,
  description,
  showTable,
  onToggleTable,
}: ChartHeaderProps) {
  return (
    <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
      <div>
        <CardTitle>{title}</CardTitle>
        <CardDescription className="mt-1">{description}</CardDescription>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 px-2 text-xs text-muted-foreground"
        onClick={onToggleTable}
        aria-label={showTable ? `Show chart for ${title}` : `Show accessible table for ${title}`}
      >
        {showTable ? (
          <>
            <BarChart3 className="h-3.5 w-3.5" />
            Chart
          </>
        ) : (
          <>
            <Table2 className="h-3.5 w-3.5" />
            Table
          </>
        )}
      </Button>
    </CardHeader>
  );
}

// 1. Breaking changes by category — Bar Chart
export function BreakingChangesByCategoryChart({
  findings,
  selectedCategory,
  onSelectCategory,
}: {
  findings: CompatibilityFinding[];
  selectedCategory?: CompatibilityRuleCode | "ALL";
  onSelectCategory?: (code: CompatibilityRuleCode) => void;
}) {
  const [showTable, setShowTable] = useState(false);

  const data = useMemo(() => {
    const counts = new Map<CompatibilityRuleCode, number>();
    for (const f of findings) {
      if (f.severity === "BREAKING") {
        counts.set(f.code, (counts.get(f.code) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([code, count]) => ({
        code,
        label: formatRuleCode(code),
        count,
      }))
      .sort((a, b) => b.count - a.count);
  }, [findings]);

  return (
    <Card>
      <ChartHeader
        title="Breaking Changes by Category"
        description="Click a bar to filter deterministic findings by rule code."
        showTable={showTable}
        onToggleTable={() => setShowTable((v) => !v)}
      />
      <CardContent>
        {data.length === 0 ? (
          <div className="flex h-56 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
            No breaking changes detected in this analysis.
          </div>
        ) : showTable ? (
          <div className="max-h-56 overflow-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Category</th>
                  <th className="px-3 py-2 font-medium">Rule Code</th>
                  <th className="px-3 py-2 text-right font-medium">Count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.map((row) => (
                  <tr key={row.code} className="hover:bg-accent/50">
                    <td className="px-3 py-2">{row.label}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{row.code}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      {row.count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-56 w-full" role="img" aria-label="Bar chart of breaking changes by category">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                  axisLine={{ stroke: "#334155" }}
                  tickLine={false}
                  interval={0}
                  angle={-20}
                  textAnchor="end"
                  height={64}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#334155" }}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: number) => [`${value} finding(s)`, "Breaking"]}
                />
                <Bar
                  dataKey="count"
                  name="Breaking Findings"
                  fill="#ef4444"
                  radius={[4, 4, 0, 0]}
                  cursor={onSelectCategory ? "pointer" : "default"}
                  onClick={(entry) => {
                    if (onSelectCategory && entry?.code) {
                      onSelectCategory(entry.code as CompatibilityRuleCode);
                    }
                  }}
                >
                  {data.map((entry) => {
                    const isSelected =
                      selectedCategory && selectedCategory !== "ALL" && selectedCategory === entry.code;
                    return (
                      <Cell
                        key={entry.code}
                        fill={isSelected ? "#38bdf8" : "#ef4444"}
                        fillOpacity={
                          selectedCategory && selectedCategory !== "ALL" && !isSelected ? 0.35 : 0.9
                        }
                      />
                    );
                  })}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// 2. Consumer impact distribution — Donut Chart
const IMPACT_COLORS: Record<ConsumerImpactLevel, string> = {
  DIRECT_IMPACT: "#ef4444",
  POSSIBLE_IMPACT: "#f59e0b",
  NO_KNOWN_IMPACT: "#10b981",
};

export function ConsumerImpactDonutChart({
  summary,
  selectedLevel,
  onSelectLevel,
}: {
  summary: ConsumerImpactReport["summary"];
  selectedLevel?: ConsumerImpactLevel | "ALL";
  onSelectLevel?: (level: ConsumerImpactLevel) => void;
}) {
  const [showTable, setShowTable] = useState(false);

  const data = useMemo(() => {
    const rows: Array<{ level: ConsumerImpactLevel; name: string; value: number }> = [
      { level: "DIRECT_IMPACT", name: "Direct Impact", value: summary.directlyImpacted },
      { level: "POSSIBLE_IMPACT", name: "Possible Impact", value: summary.possiblyImpacted },
      { level: "NO_KNOWN_IMPACT", name: "No Known Impact", value: summary.noKnownImpact },
    ];
    return rows.filter((r) => r.value > 0);
  }, [summary]);

  return (
    <Card>
      <ChartHeader
        title="Consumer Impact Distribution"
        description="Click a segment to filter affected consumers."
        showTable={showTable}
        onToggleTable={() => setShowTable((v) => !v)}
      />
      <CardContent>
        {summary.totalConsumers === 0 || data.length === 0 ? (
          <div className="flex h-56 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
            No consumer manifests were included in this analysis.
          </div>
        ) : showTable ? (
          <div className="max-h-56 overflow-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Impact Level</th>
                  <th className="px-3 py-2 text-right font-medium">Consumers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.map((row) => (
                  <tr key={row.level} className="hover:bg-accent/50">
                    <td className="px-3 py-2">{row.name}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      {row.value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-56 w-full" role="img" aria-label="Donut chart of consumer impact distribution">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="48%"
                  innerRadius={48}
                  outerRadius={76}
                  paddingAngle={3}
                  cursor={onSelectLevel ? "pointer" : "default"}
                  onClick={(entry) => {
                    if (onSelectLevel && entry?.level) {
                      onSelectLevel(entry.level as ConsumerImpactLevel);
                    }
                  }}
                >
                  {data.map((entry) => {
                    const dimmed =
                      selectedLevel && selectedLevel !== "ALL" && selectedLevel !== entry.level;
                    return (
                      <Cell
                        key={entry.level}
                        fill={IMPACT_COLORS[entry.level]}
                        fillOpacity={dimmed ? 0.3 : 0.92}
                        stroke="#0f172a"
                        strokeWidth={2}
                      />
                    );
                  })}
                </Pie>
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: number, name: string) => [`${value} consumer(s)`, name]}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// 3. Affected consumers ranking — Horizontal Bar Chart
export function AffectedConsumersRankingChart({
  impacts,
  onSelectConsumer,
}: {
  impacts: ConsumerImpact[];
  onSelectConsumer?: (consumerId: string) => void;
}) {
  const [showTable, setShowTable] = useState(false);

  const data = useMemo(
    () =>
      [...impacts]
        .map((c) => ({
          consumerId: c.consumerId,
          name: c.consumerName,
          findings: c.findingIds.length,
          operations: c.affectedOperations.length,
          impactLevel: c.impactLevel,
        }))
        .sort((a, b) => b.findings - a.findings)
        .slice(0, 10),
    [impacts],
  );

  return (
    <Card>
      <ChartHeader
        title="Affected Consumers Ranking"
        description="Ranked by number of matched compatibility findings."
        showTable={showTable}
        onToggleTable={() => setShowTable((v) => !v)}
      />
      <CardContent>
        {data.length === 0 ? (
          <div className="flex h-56 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
            No consumer impact records available.
          </div>
        ) : showTable ? (
          <div className="max-h-56 overflow-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Consumer</th>
                  <th className="px-3 py-2 text-right font-medium">Matched Findings</th>
                  <th className="px-3 py-2 text-right font-medium">Affected Ops</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.map((row) => (
                  <tr key={row.consumerId} className="hover:bg-accent/50">
                    <td className="px-3 py-2">{row.name}</td>
                    <td className="px-3 py-2 text-right font-mono font-semibold">
                      {row.findings}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{row.operations}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-56 w-full" role="img" aria-label="Horizontal bar chart ranking affected consumers">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 16, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#334155" }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={120}
                  tick={{ fill: "#cbd5e1", fontSize: 11 }}
                  axisLine={{ stroke: "#334155" }}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  formatter={(value: number) => [`${value} finding(s)`, "Matched Findings"]}
                />
                <Bar
                  dataKey="findings"
                  name="Matched Findings"
                  radius={[0, 4, 4, 0]}
                  cursor={onSelectConsumer ? "pointer" : "default"}
                  onClick={(entry) => {
                    if (onSelectConsumer && entry?.consumerId) {
                      onSelectConsumer(String(entry.consumerId));
                    }
                  }}
                >
                  {data.map((entry) => (
                    <Cell
                      key={entry.consumerId}
                      fill={IMPACT_COLORS[entry.impactLevel]}
                      fillOpacity={0.9}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// 4. Historical breaking-change trends — Line Chart (real persisted analyses only!)
export function HistoricalTrendsLineChart({
  analyses,
  isDemo,
}: {
  analyses: AnalysisListItem[];
  isDemo?: boolean;
}) {
  const [showTable, setShowTable] = useState(false);

  const realAnalyses = useMemo(
    () =>
      analyses
        .filter((a) => !a.isDemo)
        .slice()
        .sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
        ),
    [analyses],
  );

  const chartData = useMemo(
    () =>
      realAnalyses.map((item) => ({
        analysisId: item.analysisId,
        date: formatShortDate(item.createdAt),
        title: `${item.newSpecification.title} v${item.newSpecification.version}`,
        breaking: item.summary.compatibility.breakingChanges,
        nonBreaking: item.summary.compatibility.nonBreakingChanges,
        directConsumers: item.summary.consumerImpact.directlyImpacted,
      })),
    [realAnalyses],
  );

  return (
    <Card>
      <ChartHeader
        title="Historical Breaking-Change Trends"
        description="Derived strictly from persisted backend analyses."
        showTable={showTable}
        onToggleTable={() => setShowTable((v) => !v)}
      />
      <CardContent>
        {isDemo ? (
          <div className="flex h-56 items-center justify-center rounded-md border border-dashed border-amber-500/30 bg-amber-500/5 px-4 text-center text-xs text-amber-200">
            Historical trend charts are disabled in Demo Mode to avoid fabricating analysis history. Switch to Live Mode with at least 2 persisted analyses to view trends.
          </div>
        ) : chartData.length < 2 ? (
          <div className="flex h-56 items-center justify-center rounded-md border border-dashed border-border px-4 text-center text-xs text-muted-foreground">
            Insufficient persisted history ({chartData.length} saved{" "}
            {chartData.length === 1 ? "analysis" : "analyses"}). Run at least 2 live analyses to plot historical trends.
          </div>
        ) : showTable ? (
          <div className="max-h-56 overflow-auto rounded-md border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">API Version</th>
                  <th className="px-3 py-2 text-right font-medium">Breaking</th>
                  <th className="px-3 py-2 text-right font-medium">Direct Consumers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {chartData.map((row) => (
                  <tr key={row.analysisId} className="hover:bg-accent/50">
                    <td className="px-3 py-2">{row.date}</td>
                    <td className="px-3 py-2">{row.title}</td>
                    <td className="px-3 py-2 text-right font-mono text-red-400">
                      {row.breaking}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-amber-300">
                      {row.directConsumers}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="h-56 w-full" role="img" aria-label="Line chart of historical breaking-change trends">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="date"
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#334155" }}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  axisLine={{ stroke: "#334155" }}
                />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Line
                  type="monotone"
                  dataKey="breaking"
                  name="Breaking Changes"
                  stroke="#ef4444"
                  strokeWidth={2}
                  dot={{ r: 4 }}
                />
                <Line
                  type="monotone"
                  dataKey="directConsumers"
                  name="Direct Impact Consumers"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  dot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// 5. Endpoint / Change Category Matrix — Compact Heatmap
export function EndpointCategoryMatrix({
  findings,
  onSelectCell,
}: {
  findings: CompatibilityFinding[];
  onSelectCell?: (endpoint: string, code: CompatibilityRuleCode) => void;
}) {
  const matrix = useMemo(() => {
    const endpointsSet = new Set<string>();
    const codesSet = new Set<CompatibilityRuleCode>();
    const cellCounts = new Map<string, number>();

    for (const f of findings) {
      const endpoint = `${f.method ? f.method.toUpperCase() + " " : ""}${f.path}`;
      endpointsSet.add(endpoint);
      codesSet.add(f.code);
      const key = `${endpoint}::${f.code}`;
      cellCounts.set(key, (cellCounts.get(key) ?? 0) + 1);
    }

    const endpoints = Array.from(endpointsSet);
    const codes = Array.from(codesSet);
    return { endpoints, codes, cellCounts };
  }, [findings]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Endpoint × Change Category Matrix</CardTitle>
        <CardDescription>
          Compact heatmap of findings per endpoint and rule category. Click any non-zero cell to filter findings.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {matrix.endpoints.length === 0 ? (
          <div className="flex h-32 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
            No endpoint findings to display in the matrix.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-secondary/60 text-muted-foreground">
                <tr>
                  <th className="sticky left-0 bg-secondary/90 px-3 py-2 font-medium">
                    Endpoint
                  </th>
                  {matrix.codes.map((code) => (
                    <th key={code} className="whitespace-nowrap px-3 py-2 text-center font-medium">
                      {formatRuleCode(code)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {matrix.endpoints.map((endpoint) => (
                  <tr key={endpoint} className="hover:bg-accent/30">
                    <td className="sticky left-0 whitespace-nowrap bg-card px-3 py-2 font-mono text-[11px] font-medium">
                      {endpoint}
                    </td>
                    {matrix.codes.map((code) => {
                      const count = matrix.cellCounts.get(`${endpoint}::${code}`) ?? 0;
                      const intensity =
                        count === 0
                          ? "bg-transparent text-muted-foreground/40"
                          : count === 1
                            ? "bg-red-500/20 text-red-300 hover:bg-red-500/35"
                            : "bg-red-500/40 text-red-100 font-semibold hover:bg-red-500/55";
                      return (
                        <td key={code} className="px-2 py-1.5 text-center">
                          {count > 0 && onSelectCell ? (
                            <button
                              type="button"
                              onClick={() => onSelectCell(endpoint, code)}
                              className={`inline-flex h-7 w-9 items-center justify-center rounded font-mono text-xs transition-colors ${intensity}`}
                              title={`${endpoint} — ${formatRuleCode(code)}: ${count}`}
                            >
                              {count}
                            </button>
                          ) : (
                            <span
                              className={`inline-flex h-7 w-9 items-center justify-center rounded font-mono text-xs ${intensity}`}
                            >
                              {count}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
