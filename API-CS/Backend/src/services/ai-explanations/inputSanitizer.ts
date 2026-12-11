import type { AiExplanationInput } from "./types";

export interface SanitizedFinding {
  id: string;
  code: string;
  severity: string;
  path: string;
  method?: string;
  location: string;
  description: string;
  changedComponent?: string;
  oldValue?: string;
  newValue?: string;
}

export interface SanitizedConsumerImpact {
  consumerId: string;
  consumerName: string;
  impactLevel: string;
  findingIds: string[];
  affectedOperations: string[];
  affectedDependencies: string[];
  explanations: string[];
}

export interface SanitizedAiEvidence {
  counts: {
    breakingFindings: number;
    nonBreakingFindings: number;
    directlyImpactedConsumers: number;
    possiblyImpactedConsumers: number;
    noKnownImpactConsumers: number;
    registeredConsumers: number;
  };
  findings: SanitizedFinding[];
  consumers: SanitizedConsumerImpact[];
  compatibilityDiagnostics: Array<{ code: string; path: string; message: string }>;
  consumerDiagnostics: Array<{ message: string; affectedConsumerIds: string[] }>;
  liveValidation?: {
    operation: string;
    outcome: string;
    actualStatusCode: number;
    expectedStatusCode?: string;
    checks: Array<{
      category: string;
      status: string;
      path?: string;
      message: string;
    }>;
  };
  registeredConsumerReportProvided: boolean;
}

const SECRET_PATTERNS: readonly RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\b(authorization)\s*[:=]\s*(?:(?:basic|bearer)\s+)?(?:"[^"]*"|'[^']*'|[^,\s;"']+)/gi,
  /\b(api[_ -]?key|token|password|secret|authorization)\s*[:=]\s*["']?[^,\s;"']+/gi,
];

function boundedText(value: string, maximum = 1_000): string {
  let safe = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ");
  for (const pattern of SECRET_PATTERNS) {
    safe = safe.replace(pattern, (_match, label: string | undefined) =>
      label ? `${label}=[redacted]` : "Bearer [redacted]",
    );
  }
  safe = safe.replace(/\s+/g, " ").trim();
  return safe.length > maximum ? `${safe.slice(0, maximum)} [truncated]` : safe;
}

function compactValue(value: unknown): string {
  if (value === undefined) return "not provided";
  if (value === null) return "null";
  if (typeof value === "string") return boundedText(value, 160);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return `array (${value.length} items; values omitted)`;
  if (typeof value === "object") return "structured value (contents omitted)";
  return "value omitted";
}

function findingComponent(finding: AiExplanationInput["compatibilityReport"]["findings"][number]): string {
  const parts: string[] = [finding.location];
  if (finding.parameterName) parts.push(`parameter ${finding.parameterIn ?? ""} ${finding.parameterName}`.trim());
  if (finding.responseStatusCode) parts.push(`response ${finding.responseStatusCode}`);
  if (finding.mediaType) parts.push(`media type ${finding.mediaType}`);
  if (finding.propertyPath) parts.push(`property ${finding.propertyPath}`);
  return boundedText(parts.join("; "), 300);
}

export function sanitizeExplanationInput(input: AiExplanationInput): SanitizedAiEvidence {
  const findings = input.compatibilityReport.findings.map((finding) => ({
    id: finding.id,
    code: finding.code,
    severity: finding.severity,
    path: boundedText(finding.path, 500),
    ...(finding.method ? { method: finding.method.toUpperCase() } : {}),
    location: finding.location,
    description: boundedText(finding.description),
    changedComponent: findingComponent(finding),
    ...(finding.oldValue !== undefined ? { oldValue: compactValue(finding.oldValue) } : {}),
    ...(finding.newValue !== undefined ? { newValue: compactValue(finding.newValue) } : {}),
  }));
  const impacts = input.consumerImpactReport?.impacts ?? [];
  const consumers = impacts.map((impact) => ({
    consumerId: impact.consumerId,
    consumerName: boundedText(impact.consumerName, 300),
    impactLevel: impact.impactLevel,
    findingIds: [...impact.findingIds],
    affectedOperations: impact.affectedOperations.map((operation) =>
      `${operation.method} ${boundedText(operation.path, 500)}`,
    ),
    affectedDependencies: [
      ...new Set([
        ...impact.affectedDetails.map((detail) => {
          const parts = [`finding ${detail.findingId}`];
          if (detail.parameterName) parts.push(`parameter ${detail.parameterIn ?? ""} ${detail.parameterName}`.trim());
          if (detail.propertyPath) parts.push(`property ${detail.propertyPath}`);
          if (detail.responseStatusCode) parts.push(`response ${detail.responseStatusCode}`);
          if (detail.mediaType) parts.push(`media type ${detail.mediaType}`);
          return boundedText(parts.join("; "), 500);
        }),
        ...impact.affectedOperations.map((operation) =>
          `${operation.method} ${boundedText(operation.path, 500)}`,
        ),
      ]),
    ],
    explanations: impact.explanations.map((explanation) => boundedText(explanation)),
  }));
  const breakingFindings = findings.filter((finding) => finding.severity === "BREAKING").length;
  const live = input.liveValidationReport;

  return {
    counts: {
      breakingFindings,
      nonBreakingFindings: findings.length - breakingFindings,
      directlyImpactedConsumers: input.consumerImpactReport?.summary.directlyImpacted ?? 0,
      possiblyImpactedConsumers: input.consumerImpactReport?.summary.possiblyImpacted ?? 0,
      noKnownImpactConsumers: input.consumerImpactReport?.summary.noKnownImpact ?? 0,
      registeredConsumers: input.consumerImpactReport?.summary.totalConsumers ?? 0,
    },
    findings,
    consumers,
    compatibilityDiagnostics: input.compatibilityReport.diagnostics.map((diagnostic) => ({
      code: diagnostic.code,
      path: boundedText(diagnostic.path, 500),
      message: boundedText(diagnostic.message),
    })),
    consumerDiagnostics: (input.consumerImpactReport?.diagnostics ?? []).map((diagnostic) => ({
      message: boundedText(diagnostic.message),
      affectedConsumerIds: [...diagnostic.affectedConsumerIds],
    })),
    ...(live
      ? {
          liveValidation: {
            operation: `${live.operation.method} ${boundedText(live.operation.path, 500)}`,
            outcome: live.overallStatus,
            actualStatusCode: live.actualStatusCode,
            ...(live.expectedStatusCode ? { expectedStatusCode: live.expectedStatusCode } : {}),
            checks: live.checks.slice(0, 40).map((check) => ({
              category: check.category,
              status: check.status,
              ...(check.path ? { path: boundedText(check.path, 300) } : {}),
              message: boundedText(check.message, 500),
            })),
          },
        }
      : {}),
    registeredConsumerReportProvided: input.consumerImpactReport !== undefined,
  };
}

export { boundedText };
