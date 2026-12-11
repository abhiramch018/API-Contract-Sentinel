import { Badge } from "@/components/ui/Badge";
import { formatImpactLevel, formatRuleCode } from "@/utils/formatters";
import type {
  AnalysisAiStatus,
  CompatibilityRuleCode,
  ConsumerImpactLevel,
} from "@/types/analysis";

export function SeverityBadge({
  severity,
}: {
  severity: "BREAKING" | "NON_BREAKING";
}) {
  return severity === "BREAKING" ? (
    <Badge variant="destructive">BREAKING</Badge>
  ) : (
    <Badge variant="success">NON-BREAKING</Badge>
  );
}

export function ImpactLevelBadge({ level }: { level: ConsumerImpactLevel }) {
  if (level === "DIRECT_IMPACT") {
    return <Badge variant="destructive">{formatImpactLevel(level)}</Badge>;
  }
  if (level === "POSSIBLE_IMPACT") {
    return <Badge variant="warning">{formatImpactLevel(level)}</Badge>;
  }
  return <Badge variant="success">{formatImpactLevel(level)}</Badge>;
}

export function MethodBadge({ method }: { method?: string }) {
  if (!method) return null;
  const upper = method.toUpperCase();
  const colorMap: Record<string, string> = {
    GET: "border-sky-500/30 bg-sky-500/15 text-sky-300",
    POST: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
    PUT: "border-amber-500/30 bg-amber-500/15 text-amber-300",
    PATCH: "border-violet-500/30 bg-violet-500/15 text-violet-300",
    DELETE: "border-red-500/30 bg-red-500/15 text-red-300",
  };
  const cls = colorMap[upper] ?? "border-border bg-secondary text-secondary-foreground";
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${cls}`}
    >
      {upper}
    </span>
  );
}

export function AiStatusBadge({ status }: { status: AnalysisAiStatus }) {
  if (status === "GENERATED") {
    return <Badge variant="default">AI Generated</Badge>;
  }
  if (status === "DISABLED") {
    return <Badge variant="outline">AI Disabled</Badge>;
  }
  if (status === "UNAVAILABLE") {
    return <Badge variant="warning">AI Unavailable</Badge>;
  }
  return <Badge variant="destructive">AI Failed</Badge>;
}

export function RuleCodeBadge({ code }: { code: CompatibilityRuleCode }) {
  return (
    <Badge variant="secondary" className="font-mono text-[11px]">
      {formatRuleCode(code)}
    </Badge>
  );
}
