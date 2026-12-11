import { createHash } from "node:crypto";
import type {
  LiveCheckCategory,
  LiveCheckStatus,
  LiveOverallStatus,
  LiveValidationCheck,
  LiveValidationDiagnostic,
  LiveValidationReport,
  LiveHttpMethod,
} from "./types";

export interface LiveCheckInput {
  category: LiveCheckCategory;
  identity: string;
  status: LiveCheckStatus;
  severity: LiveValidationCheck["severity"];
  message: string;
  path?: string;
  expected?: LiveValidationCheck["expected"];
  actual?: LiveValidationCheck["actual"];
}

const categoryOrder: Record<LiveCheckCategory, number> = {
  STATUS: 0,
  CONTENT_TYPE: 1,
  RESPONSE_HEADER: 2,
  RESPONSE_BODY: 3,
  RESPONSE_SCHEMA: 4,
};
const displayMethods: Record<LiveHttpMethod, Uppercase<LiveHttpMethod>> = {
  get: "GET",
  post: "POST",
  put: "PUT",
  patch: "PATCH",
  delete: "DELETE",
  head: "HEAD",
  options: "OPTIONS",
};
const MAX_REPORTED_CHECKS = 1_000;
const MAX_REPORTED_DIAGNOSTICS = 1_000;

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function createLiveCheck(input: LiveCheckInput): LiveValidationCheck {
  return {
    id: JSON.stringify([input.category, input.identity]),
    category: input.category,
    status: input.status,
    severity: input.severity,
    message: input.message,
    ...(input.path ? { path: input.path } : {}),
    ...(input.expected !== undefined ? { expected: input.expected } : {}),
    ...(input.actual !== undefined ? { actual: input.actual } : {}),
  };
}

export function createLiveValidationReport(input: {
  operation: { method: LiveHttpMethod; path: string };
  target: string;
  startedAt: Date;
  durationMs: number;
  actualStatusCode: number;
  expectedStatusCode?: string;
  actualContentType?: string;
  expectedContentTypes: readonly string[];
  checks: readonly LiveValidationCheck[];
  diagnostics: readonly LiveValidationDiagnostic[];
}): LiveValidationReport {
  const sortedChecks = [...input.checks].sort(
    (left, right) =>
      categoryOrder[left.category] - categoryOrder[right.category] ||
      compareText(left.path ?? "", right.path ?? "") ||
      compareText(left.id, right.id),
  );
  const checks = sortedChecks.slice(0, MAX_REPORTED_CHECKS);
  const sortedDiagnostics = [...input.diagnostics].sort(
    (left, right) =>
      compareText(left.path ?? "", right.path ?? "") ||
      compareText(left.code, right.code) ||
      compareText(left.message, right.message),
  );
  const diagnostics = sortedDiagnostics.slice(0, MAX_REPORTED_DIAGNOSTICS);
  if (sortedChecks.length > MAX_REPORTED_CHECKS) {
    diagnostics.push({
      code: "REPORT_CHECKS_LIMIT",
      message: "Additional validation checks were omitted from the report.",
      severity: "WARNING",
    });
  }
  if (sortedDiagnostics.length > MAX_REPORTED_DIAGNOSTICS) {
    diagnostics.push({
      code: "REPORT_DIAGNOSTICS_LIMIT",
      message: "Additional diagnostics were omitted from the report.",
      severity: "WARNING",
    });
  }
  const passed = checks.filter((check) => check.status === "PASS").length;
  const failed = checks.filter((check) => check.status === "FAIL").length;
  const warnings =
    checks.filter((check) => check.status === "WARNING").length +
    diagnostics.filter((diagnostic) => diagnostic.severity === "WARNING").length;
  const overallStatus: LiveOverallStatus =
    failed > 0 ? "FAIL" : warnings > 0 ? "WARNING" : "PASS";
  const origin = input.target;
  const validationId = createHash("sha256")
    .update(JSON.stringify([input.operation.method, input.operation.path, origin]))
    .digest("hex")
    .slice(0, 24);

  return {
    validationId,
    operation: {
      method: displayMethods[input.operation.method],
      path: input.operation.path,
    },
    target: `${origin}${input.operation.path}`,
    executionStatus: "COMPLETED",
    overallStatus,
    startedAt: input.startedAt.toISOString(),
    durationMs: Math.max(0, Math.round(input.durationMs)),
    actualStatusCode: input.actualStatusCode,
    ...(input.expectedStatusCode ? { expectedStatusCode: input.expectedStatusCode } : {}),
    ...(input.actualContentType ? { actualContentType: input.actualContentType } : {}),
    expectedContentTypes: [...input.expectedContentTypes].sort(compareText),
    checks,
    diagnostics,
    summary: { totalChecks: checks.length, passed, failed, warnings },
  };
}
