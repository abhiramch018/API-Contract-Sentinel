import type {
  AnalysisRecord,
  CompatibilityRuleCode,
  ConsumerImpactLevel,
} from "@/types/analysis";

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
  }).format(date);
}

export const RULE_CODE_LABELS: Record<CompatibilityRuleCode, string> = {
  PATH_REMOVED: "Path Removed",
  OPERATION_REMOVED: "Operation Removed",
  REQUEST_PARAMETER_REQUIRED: "Request Param Required",
  REQUIRED_PARAMETER_ADDED: "Required Param Added",
  REQUEST_BODY_REQUIRED: "Request Body Required",
  REQUIRED_REQUEST_PROPERTY_ADDED: "Required Request Prop",
  RESPONSE_PROPERTY_REMOVED: "Response Prop Removed",
  RESPONSE_PROPERTY_TYPE_CHANGED: "Response Type Changed",
  RESPONSE_REMOVED: "Response Removed",
  RESPONSE_MEDIA_TYPE_REMOVED: "Media Type Removed",
};

export function formatRuleCode(code: CompatibilityRuleCode): string {
  return RULE_CODE_LABELS[code] ?? code.replace(/_/g, " ");
}

export const IMPACT_LEVEL_LABELS: Record<ConsumerImpactLevel, string> = {
  DIRECT_IMPACT: "Direct Impact",
  POSSIBLE_IMPACT: "Possible Impact",
  NO_KNOWN_IMPACT: "No Known Impact",
};

export function formatImpactLevel(level: ConsumerImpactLevel): string {
  return IMPACT_LEVEL_LABELS[level] ?? level;
}

export function formatJsonValue(value: unknown): string {
  if (value === undefined) return "undefined";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function buildMarkdownReport(analysis: AnalysisRecord): string {
  const lines: string[] = [
    `# API Contract Sentinel — Analysis Report`,
    ``,
    `- **Analysis ID:** \`${analysis.analysisId}\``,
    `- **Created At:** ${formatDateTime(analysis.createdAt)}`,
    `- **Old Spec:** ${analysis.oldSpecification.title} v${analysis.oldSpecification.version} (OpenAPI ${analysis.oldSpecification.openapiVersion})`,
    `- **New Spec:** ${analysis.newSpecification.title} v${analysis.newSpecification.version} (OpenAPI ${analysis.newSpecification.openapiVersion})`,
    ``,
    `## Compatibility Summary`,
    `- Total Findings: ${analysis.summary.compatibility.totalFindings}`,
    `- Breaking Changes: ${analysis.summary.compatibility.breakingChanges}`,
    `- Non-Breaking Changes: ${analysis.summary.compatibility.nonBreakingChanges}`,
    ``,
    `## Consumer Impact Summary`,
    `- Total Consumers: ${analysis.summary.consumerImpact.totalConsumers}`,
    `- Directly Impacted: ${analysis.summary.consumerImpact.directlyImpacted}`,
    `- Possibly Impacted: ${analysis.summary.consumerImpact.possiblyImpacted}`,
    `- No Known Impact: ${analysis.summary.consumerImpact.noKnownImpact}`,
    ``,
    `## Deterministic Findings`,
  ];

  if (analysis.compatibilityReport.findings.length === 0) {
    lines.push(`No compatibility findings detected.`);
  } else {
    const explanations = new Map(
      analysis.findingExplanations.map((explanation) => [explanation.findingId, explanation]),
    );
    for (const f of analysis.compatibilityReport.findings) {
      const explanation = explanations.get(f.id);
      lines.push(
        `### [${f.severity}] ${f.code} — ${f.method ? f.method.toUpperCase() + " " : ""}${f.path}`,
        `- **Location:** ${f.location}`,
        `- **Problem Summary:** ${explanation?.problemSummary ?? f.description}`,
        ...(explanation ? [
          `- **Why This Matters:** ${explanation.whyItMatters}`,
          `- **Potential Impact:** ${explanation.potentialImpact}`,
          `- **Recommended Action:** ${explanation.recommendedAction}`,
          `- **Rule Reference:** \`${explanation.ruleReference.id}\` (${explanation.ruleReference.classification})`,
          `- **Before:** ${explanation.before.available ? `\`${formatJsonValue(explanation.before.value)}\`` : "Not recorded in finding metadata"}`,
          `- **After:** ${explanation.after.available ? `\`${formatJsonValue(explanation.after.value)}\`` : "Not recorded in finding metadata"}`,
          ...(explanation.changeLocation.jsonPointer
            ? [`- **JSON Pointer:** \`${explanation.changeLocation.jsonPointer}\``]
            : []),
        ] : []),
        ``,
      );
    }
  }

  return lines.join("\n");
}
