import { z } from "zod";
import type { CompatibilityReport, HttpMethod } from "../compatibility/types";
import type { ConsumerImpactReport } from "../consumer-impact/types";
import type { LiveValidationReport } from "../live-validation/types";
import type { AiExplanationInput } from "./types";
import { AiExplanationError } from "./aiErrors";

const httpMethods = [
  "get", "post", "put", "patch", "delete", "options", "head", "trace",
] as const satisfies readonly HttpMethod[];
const upperHttpMethods = [
  "GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD", "TRACE",
] as const;
const findingCodes = [
  "PATH_REMOVED",
  "OPERATION_REMOVED",
  "REQUEST_PARAMETER_REQUIRED",
  "REQUIRED_PARAMETER_ADDED",
  "REQUEST_BODY_REQUIRED",
  "REQUIRED_REQUEST_PROPERTY_ADDED",
  "RESPONSE_PROPERTY_REMOVED",
  "RESPONSE_PROPERTY_TYPE_CHANGED",
  "RESPONSE_REMOVED",
  "RESPONSE_MEDIA_TYPE_REMOVED",
] as const;
const findingLocations = [
  "path",
  "operation",
  "request-parameter",
  "request-body",
  "request-schema",
  "response",
  "response-schema",
] as const;
const impactLevels = ["DIRECT_IMPACT", "POSSIBLE_IMPACT", "NO_KNOWN_IMPACT"] as const;
const consumerTypes = ["FRONTEND", "MOBILE", "BACKEND", "EXTERNAL_PARTNER"] as const;
const parameterLocations = ["path", "query", "header", "cookie"] as const;
const diagnosticCodes = [
  "UNSUPPORTED_SCHEMA_CONSTRUCT",
  "UNRESOLVED_REFERENCE",
  "EXTERNAL_REFERENCE",
  "REFERENCE_CYCLE",
  "MALFORMED_SCHEMA",
  "UNANALYZED_REQUEST_CHANGE",
  "UNANALYZED_RESPONSE_CHANGE",
  "RESPONSE_SCHEMA_UNAVAILABLE",
  "UNSUPPORTED_PATH_ITEM_REFERENCE",
] as const;

const identifier = z.string().min(1).max(512);
const shortText = z.string().max(512);
const descriptionText = z.string().max(4_000);

const findingSchema = z.object({
  id: identifier,
  code: z.enum(findingCodes),
  severity: z.enum(["BREAKING", "NON_BREAKING"]),
  path: z.string().min(1).max(2_048),
  method: z.enum(httpMethods).optional(),
  location: z.enum(findingLocations),
  description: descriptionText,
  oldValue: z.unknown().optional(),
  newValue: z.unknown().optional(),
  parameterName: shortText.optional(),
  parameterIn: shortText.optional(),
  responseStatusCode: shortText.optional(),
  mediaType: shortText.optional(),
  propertyPath: shortText.optional(),
}).strict();

const compatibilityDiagnosticSchema = z.object({
  id: identifier,
  code: z.enum(diagnosticCodes),
  path: z.string().max(2_048),
  message: descriptionText,
  method: z.enum(httpMethods).optional(),
  location: z.enum(findingLocations).optional(),
  propertyPath: shortText.optional(),
  responseStatusCode: shortText.optional(),
  mediaType: shortText.optional(),
  keyword: shortText.optional(),
}).strict();

export const compatibilityReportSchema = z.object({
  summary: z.object({
    totalFindings: z.number().int().nonnegative().max(500),
    breakingChanges: z.number().int().nonnegative().max(500),
    nonBreakingChanges: z.number().int().nonnegative().max(500),
  }).strict(),
  findings: z.array(findingSchema).max(500),
  diagnostics: z.array(compatibilityDiagnosticSchema).max(500),
}).strict().superRefine((report, context) => {
  const breaking = report.findings.filter((finding) => finding.severity === "BREAKING").length;
  const nonBreaking = report.findings.length - breaking;
  if (
    report.summary.totalFindings !== report.findings.length ||
    report.summary.breakingChanges !== breaking ||
    report.summary.nonBreakingChanges !== nonBreaking
  ) {
    context.addIssue({
      code: "custom",
      path: ["summary"],
      message: "Compatibility summary counts do not match the deterministic findings.",
    });
  }
  const ids = report.findings.map((finding) => finding.id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({
      code: "custom",
      path: ["findings"],
      message: "Compatibility finding IDs must be unique.",
    });
  }
  const diagnosticIds = report.diagnostics.map((diagnostic) => diagnostic.id);
  if (new Set(diagnosticIds).size !== diagnosticIds.length) {
    context.addIssue({
      code: "custom",
      path: ["diagnostics"],
      message: "Compatibility diagnostic IDs must be unique.",
    });
  }
});

const consumerImpactSchema = z.object({
  consumerId: identifier,
  consumerName: shortText,
  impactLevel: z.enum(impactLevels),
  findingIds: z.array(identifier).max(500),
  affectedOperations: z.array(z.object({
    method: z.enum(upperHttpMethods),
    path: z.string().min(1).max(2_048),
  }).strict()).max(500),
  explanations: z.array(descriptionText).max(100),
  affectedDetails: z.array(z.object({
    findingId: identifier,
    propertyPath: shortText.optional(),
    parameterName: shortText.optional(),
    parameterIn: shortText.optional(),
    responseStatusCode: shortText.optional(),
    mediaType: shortText.optional(),
  }).strict()).max(500),
}).strict();

const consumerImpactDiagnosticSchema = z.object({
  id: identifier,
  code: z.literal("COMPATIBILITY_DIAGNOSTIC_UNMAPPED"),
  compatibilityDiagnosticId: identifier,
  message: descriptionText,
  affectedConsumerIds: z.array(identifier).max(500),
}).strict();

export const consumerImpactReportSchema = z.object({
  summary: z.object({
    totalConsumers: z.number().int().nonnegative().max(500),
    directlyImpacted: z.number().int().nonnegative().max(500),
    possiblyImpacted: z.number().int().nonnegative().max(500),
    noKnownImpact: z.number().int().nonnegative().max(500),
  }).strict(),
  impacts: z.array(consumerImpactSchema).max(500),
  diagnostics: z.array(consumerImpactDiagnosticSchema).max(500),
}).strict();

const liveCheckSchema = z.object({
  id: identifier,
  category: z.enum(["STATUS", "CONTENT_TYPE", "RESPONSE_HEADER", "RESPONSE_BODY", "RESPONSE_SCHEMA"]),
  status: z.enum(["PASS", "FAIL", "WARNING"]),
  severity: z.enum(["INFO", "LOW", "MEDIUM", "HIGH"]),
  message: descriptionText,
  path: shortText.optional(),
  expected: z.union([z.string().max(2_000), z.number(), z.boolean(), z.null()]).optional(),
  actual: z.union([z.string().max(2_000), z.number(), z.boolean(), z.null()]).optional(),
}).strict();

const liveDiagnosticSchema = z.object({
  code: shortText,
  message: descriptionText,
  path: shortText.optional(),
  severity: z.enum(["WARNING", "ERROR"]),
}).strict();

export const liveValidationReportSchema = z.object({
  validationId: identifier,
  operation: z.object({
    method: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]),
    path: z.string().min(1).max(2_048),
  }).strict(),
  target: z.string().max(2_048),
  executionStatus: z.literal("COMPLETED"),
  overallStatus: z.enum(["PASS", "FAIL", "WARNING"]),
  startedAt: z.string().max(100),
  durationMs: z.number().nonnegative(),
  actualStatusCode: z.number().int().min(100).max(599),
  expectedStatusCode: shortText.optional(),
  actualContentType: shortText.optional(),
  expectedContentTypes: z.array(shortText).max(100),
  checks: z.array(liveCheckSchema).max(1_000),
  diagnostics: z.array(liveDiagnosticSchema).max(1_000),
  summary: z.object({
    totalChecks: z.number().int().nonnegative().max(1_000),
    passed: z.number().int().nonnegative().max(1_000),
    failed: z.number().int().nonnegative().max(1_000),
    warnings: z.number().int().nonnegative().max(2_000),
  }).strict(),
}).strict().superRefine((report, context) => {
  const passed = report.checks.filter((check) => check.status === "PASS").length;
  const failed = report.checks.filter((check) => check.status === "FAIL").length;
  const warnings =
    report.checks.filter((check) => check.status === "WARNING").length +
    report.diagnostics.filter((diagnostic) => diagnostic.severity === "WARNING").length;
  if (
    report.summary.totalChecks !== report.checks.length ||
    report.summary.passed !== passed ||
    report.summary.failed !== failed ||
    report.summary.warnings !== warnings
  ) {
    context.addIssue({
      code: "custom",
      path: ["summary"],
      message: "Live validation summary counts do not match the supplied checks and diagnostics.",
    });
  }
});

const explanationInputSchema = z.object({
  compatibilityReport: compatibilityReportSchema,
  consumerImpactReport: consumerImpactReportSchema.optional(),
  liveValidationReport: liveValidationReportSchema.optional(),
}).strict().superRefine((input, context) => {
  const breakingIds = new Set(
    input.compatibilityReport.findings
      .filter((finding) => finding.severity === "BREAKING")
      .map((finding) => finding.id),
  );
  const impactReport = input.consumerImpactReport;
  if (!impactReport) return;

  const consumerIds = impactReport.impacts.map((impact) => impact.consumerId);
  if (new Set(consumerIds).size !== consumerIds.length) {
    context.addIssue({
      code: "custom",
      path: ["consumerImpactReport", "impacts"],
      message: "Consumer IDs must be unique.",
    });
  }

  const directlyImpacted = impactReport.impacts.filter((impact) =>
    impact.impactLevel === "DIRECT_IMPACT",
  ).length;
  const possiblyImpacted = impactReport.impacts.filter((impact) =>
    impact.impactLevel === "POSSIBLE_IMPACT",
  ).length;
  const noKnownImpact = impactReport.impacts.filter((impact) =>
    impact.impactLevel === "NO_KNOWN_IMPACT",
  ).length;
  if (
    impactReport.summary.totalConsumers !== impactReport.impacts.length ||
    impactReport.summary.directlyImpacted !== directlyImpacted ||
    impactReport.summary.possiblyImpacted !== possiblyImpacted ||
    impactReport.summary.noKnownImpact !== noKnownImpact
  ) {
    context.addIssue({
      code: "custom",
      path: ["consumerImpactReport", "summary"],
      message: "Consumer impact summary counts do not match the deterministic impacts.",
    });
  }

  impactReport.impacts.forEach((impact, index) => {
    const referencedFindingIds = new Set([...impact.findingIds, ...impact.affectedDetails.map((detail) => detail.findingId)]);
    for (const id of referencedFindingIds) {
      if (!breakingIds.has(id)) {
        context.addIssue({
          code: "custom",
          path: ["consumerImpactReport", "impacts", index, "findingIds"],
          message: "Consumer impact references a finding that is not a deterministic breaking finding.",
        });
        break;
      }
    }
    if (new Set(impact.findingIds).size !== impact.findingIds.length) {
      context.addIssue({
        code: "custom",
        path: ["consumerImpactReport", "impacts", index, "findingIds"],
        message: "Consumer finding IDs must be unique.",
      });
    }
    if (
      (impact.impactLevel === "NO_KNOWN_IMPACT" && impact.findingIds.length > 0) ||
      (impact.impactLevel !== "NO_KNOWN_IMPACT" && impact.findingIds.length === 0)
    ) {
      context.addIssue({
        code: "custom",
        path: ["consumerImpactReport", "impacts", index, "impactLevel"],
        message: "Consumer impact level conflicts with its deterministic finding IDs.",
      });
    }
  });
  const compatibilityDiagnosticIds = new Set(
    input.compatibilityReport.diagnostics.map((diagnostic) => diagnostic.id),
  );
  impactReport.diagnostics.forEach((diagnostic, index) => {
    if (!compatibilityDiagnosticIds.has(diagnostic.compatibilityDiagnosticId)) {
      context.addIssue({
        code: "custom",
        path: ["consumerImpactReport", "diagnostics", index, "compatibilityDiagnosticId"],
        message: "Consumer diagnostic does not reference a known compatibility diagnostic.",
      });
    }
    if (diagnostic.affectedConsumerIds.some((id) => !consumerIds.includes(id))) {
      context.addIssue({
        code: "custom",
        path: ["consumerImpactReport", "diagnostics", index, "affectedConsumerIds"],
        message: "Consumer diagnostic references an unknown consumer.",
      });
    }
  });
});

type JsonFrame =
  | { kind: "visit"; value: unknown; depth: number }
  | { kind: "leave"; value: object };

const MAX_INPUT_DEPTH = 64;
const MAX_INPUT_NODES = 50_000;
const MAX_RAW_INPUT_CHARACTERS = 250_000;

function assertBoundedJsonInput(value: unknown): void {
  const active = new WeakSet<object>();
  const stack: JsonFrame[] = [{ kind: "visit", value, depth: 0 }];
  let nodeCount = 0;
  let characterCount = 0;

  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) continue;
    if (frame.kind === "leave") {
      active.delete(frame.value);
      continue;
    }
    nodeCount++;
    if (nodeCount > MAX_INPUT_NODES || frame.depth > MAX_INPUT_DEPTH) {
      throw new AiExplanationError("AI_INPUT_TOO_LARGE");
    }

    const current = frame.value;
    if (current === null || typeof current === "boolean") continue;
    if (typeof current === "string") {
      characterCount += current.length;
    } else if (typeof current === "number") {
      if (!Number.isFinite(current)) throw new AiExplanationError("AI_INPUT_INVALID");
      characterCount += String(current).length;
    } else if (Array.isArray(current)) {
      if (active.has(current)) throw new AiExplanationError("AI_INPUT_INVALID");
      const keys = Object.keys(current);
      if (
        Object.getPrototypeOf(current) !== Array.prototype ||
        keys.length !== current.length ||
        Object.getOwnPropertyNames(current).length !== current.length + 1 ||
        Object.getOwnPropertySymbols(current).length > 0
      ) {
        throw new AiExplanationError("AI_INPUT_INVALID");
      }
      active.add(current);
      stack.push({ kind: "leave", value: current });
      for (let index = current.length - 1; index >= 0; index--) {
        const descriptor = Object.getOwnPropertyDescriptor(current, String(index));
        if (!descriptor || !("value" in descriptor)) throw new AiExplanationError("AI_INPUT_INVALID");
        stack.push({ kind: "visit", value: descriptor.value, depth: frame.depth + 1 });
      }
    } else if (typeof current === "object") {
      if (
        Object.getPrototypeOf(current) !== Object.prototype &&
        Object.getPrototypeOf(current) !== null
      ) {
        throw new AiExplanationError("AI_INPUT_INVALID");
      }
      const keys = Object.keys(current);
      if (
        Object.getOwnPropertyNames(current).length !== keys.length ||
        Object.getOwnPropertySymbols(current).length > 0
      ) {
        throw new AiExplanationError("AI_INPUT_INVALID");
      }
      if (active.has(current)) throw new AiExplanationError("AI_INPUT_INVALID");
      active.add(current);
      stack.push({ kind: "leave", value: current });
      for (let index = keys.length - 1; index >= 0; index--) {
        const key = keys[index];
        if (key === undefined) continue;
        characterCount += key.length;
        const descriptor = Object.getOwnPropertyDescriptor(current, key);
        if (!descriptor || !("value" in descriptor)) throw new AiExplanationError("AI_INPUT_INVALID");
        stack.push({ kind: "visit", value: descriptor.value, depth: frame.depth + 1 });
      }
    } else {
      throw new AiExplanationError("AI_INPUT_INVALID");
    }

    if (characterCount > MAX_RAW_INPUT_CHARACTERS) {
      throw new AiExplanationError("AI_INPUT_TOO_LARGE");
    }
  }
}

function validateReportLimits(input: AiExplanationInput): void {
  if (
    input.compatibilityReport.findings.length > 200 ||
    input.compatibilityReport.diagnostics.length > 300 ||
    (input.consumerImpactReport?.impacts.length ?? 0) > 200 ||
    (input.liveValidationReport?.checks.length ?? 0) > 300
  ) {
    throw new AiExplanationError("AI_INPUT_TOO_LARGE");
  }
}

export function validateAiExplanationInput(input: unknown): AiExplanationInput {
  assertBoundedJsonInput(input);
  const result = explanationInputSchema.safeParse(input);
  if (!result.success) throw new AiExplanationError("AI_INPUT_INVALID");

  const compatibilityReport = result.data.compatibilityReport as CompatibilityReport;
  const consumerImpactReport = result.data.consumerImpactReport as ConsumerImpactReport | undefined;
  const liveValidationReport = result.data.liveValidationReport as LiveValidationReport | undefined;
  const validated: AiExplanationInput = {
    compatibilityReport,
    ...(consumerImpactReport ? { consumerImpactReport } : {}),
    ...(liveValidationReport ? { liveValidationReport } : {}),
  };
  validateReportLimits(validated);
  return validated;
}

export const aiModelResponseSchema = z.object({
  findingExplanations: z.array(z.object({
    findingId: identifier,
    explanation: z.string().min(1).max(4_000),
    technicalImpact: z.string().min(1).max(4_000),
    likelyFailureScenario: z.string().min(1).max(4_000),
    recommendedAction: z.string().min(1).max(4_000),
    confidence: z.string().min(1).max(1_000),
  }).strict()).max(200),
  consumerExplanations: z.array(z.object({
    consumerId: identifier,
    explanation: z.string().min(1).max(4_000),
    recommendedActions: z.array(z.string().min(1).max(2_000)).max(30),
  }).strict()).max(200),
  migrationRecommendations: z.array(z.object({
    relatedFindingIds: z.array(identifier).min(1).max(200),
    priority: z.enum(["REQUIRED", "RECOMMENDED", "OPTIONAL"]),
    category: z.enum(["REQUEST", "RESPONSE", "CONSUMER", "TESTING", "ROLLOUT", "GENERAL"]),
    title: z.string().min(1).max(300),
    description: z.string().min(1).max(2_000),
    implementationGuidance: z.string().min(1).max(4_000),
    rationale: z.string().min(1).max(2_000),
  }).strict()).max(100),
  uncertainties: z.array(z.string().min(1).max(2_000)).max(50),
}).strict();

export type ParsedAiModelResponse = z.infer<typeof aiModelResponseSchema>;
