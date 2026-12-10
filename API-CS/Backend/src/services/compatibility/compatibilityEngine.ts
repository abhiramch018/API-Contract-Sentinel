import { compareText } from "./documentUtils";
import { createComparisonContext } from "./comparisonContext";
import { comparePaths } from "./pathComparison";
import type {
  CompatibilityDiagnostic,
  CompatibilityFinding,
  CompatibilityReport,
  OpenApiDocument,
} from "./types";

function compareFindings(left: CompatibilityFinding, right: CompatibilityFinding): number {
  return (
    compareText(left.path, right.path) ||
    compareText(left.method ?? "", right.method ?? "") ||
    compareText(left.code, right.code) ||
    compareText(left.propertyPath ?? "", right.propertyPath ?? "") ||
    compareText(left.responseStatusCode ?? "", right.responseStatusCode ?? "") ||
    compareText(left.mediaType ?? "", right.mediaType ?? "") ||
    compareText(left.parameterIn ?? "", right.parameterIn ?? "") ||
    compareText(left.parameterName ?? "", right.parameterName ?? "") ||
    compareText(left.location, right.location) ||
    compareText(left.id, right.id)
  );
}

function compareDiagnostics(
  left: CompatibilityDiagnostic,
  right: CompatibilityDiagnostic,
): number {
  return (
    compareText(left.path, right.path) ||
    compareText(left.method ?? "", right.method ?? "") ||
    compareText(left.code, right.code) ||
    compareText(left.propertyPath ?? "", right.propertyPath ?? "") ||
    compareText(left.responseStatusCode ?? "", right.responseStatusCode ?? "") ||
    compareText(left.mediaType ?? "", right.mediaType ?? "") ||
    compareText(left.keyword ?? "", right.keyword ?? "") ||
    compareText(left.message, right.message) ||
    compareText(left.id, right.id)
  );
}

export function compareApiContracts(
  oldDocument: OpenApiDocument,
  newDocument: OpenApiDocument,
): CompatibilityReport {
  const context = createComparisonContext(oldDocument, newDocument);
  comparePaths(context);

  const findings = context.findings.sort(compareFindings);
  const diagnostics = context.diagnostics.sort(compareDiagnostics);
  const breakingChanges = findings.filter((finding) => finding.severity === "BREAKING").length;
  const nonBreakingChanges = findings.length - breakingChanges;

  return {
    summary: {
      totalFindings: findings.length,
      breakingChanges,
      nonBreakingChanges,
    },
    findings,
    diagnostics,
  };
}

export type {
  CompatibilityDiagnostic,
  CompatibilityFinding,
  CompatibilityReport,
  OpenApiDocument,
} from "./types";
