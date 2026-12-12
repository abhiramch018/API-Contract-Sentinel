import type {
  ComparisonContext,
  CompatibilityDiagnostic,
  CompatibilityFinding,
  CompatibilityLocation,
  CompatibilityRuleCode,
  HttpMethod,
  OpenApiDocument,
} from "./types";

export function createComparisonContext(
  oldDocument: OpenApiDocument,
  newDocument: OpenApiDocument,
): ComparisonContext {
  return {
    oldDocument,
    newDocument,
    findings: [],
    diagnostics: [],
    findingKeys: new Set<string>(),
    diagnosticKeys: new Set<string>(),
  };
}

export interface FindingInput {
  code: CompatibilityRuleCode;
  path: string;
  location: CompatibilityLocation;
  description: string;
  method?: HttpMethod;
  oldValue?: unknown;
  newValue?: unknown;
  parameterName?: string;
  parameterIn?: string;
  responseStatusCode?: string;
  mediaType?: string;
  propertyPath?: string;
  sourceLocation?: CompatibilityFinding["sourceLocation"];
}

export function addFinding(context: ComparisonContext, input: FindingInput): void {
  const identity = [
    input.code,
    input.path,
    input.method ?? "",
    input.location,
    input.parameterIn ?? "",
    input.parameterName ?? "",
    input.responseStatusCode ?? "",
    input.mediaType ?? "",
    input.propertyPath ?? "",
  ];
  const key = JSON.stringify(identity);
  if (context.findingKeys.has(key)) return;
  context.findingKeys.add(key);

  context.findings.push({
    id: key,
    code: input.code,
    severity: "BREAKING",
    path: input.path,
    location: input.location,
    description: input.description,
    ...(input.method ? { method: input.method } : {}),
    ...(input.oldValue !== undefined ? { oldValue: input.oldValue } : {}),
    ...(input.newValue !== undefined ? { newValue: input.newValue } : {}),
    ...(input.parameterName ? { parameterName: input.parameterName } : {}),
    ...(input.parameterIn ? { parameterIn: input.parameterIn } : {}),
    ...(input.responseStatusCode ? { responseStatusCode: input.responseStatusCode } : {}),
    ...(input.mediaType ? { mediaType: input.mediaType } : {}),
    ...(input.propertyPath ? { propertyPath: input.propertyPath } : {}),
    ...(input.sourceLocation ? { sourceLocation: input.sourceLocation } : {}),
  });
}

export interface DiagnosticInput {
  code: CompatibilityDiagnostic["code"];
  path: string;
  message: string;
  method?: HttpMethod;
  location?: CompatibilityLocation;
  propertyPath?: string;
  responseStatusCode?: string;
  mediaType?: string;
  keyword?: string;
}

export function addDiagnostic(context: ComparisonContext, input: DiagnosticInput): void {
  const identity = [
    input.code,
    input.path,
    input.method ?? "",
    input.location ?? "",
    input.propertyPath ?? "",
    input.responseStatusCode ?? "",
    input.mediaType ?? "",
    input.keyword ?? "",
    input.message,
  ];
  const key = JSON.stringify(identity);
  if (context.diagnosticKeys.has(key)) return;
  context.diagnosticKeys.add(key);

  context.diagnostics.push({
    id: key,
    code: input.code,
    path: input.path,
    message: input.message,
    ...(input.method ? { method: input.method } : {}),
    ...(input.location ? { location: input.location } : {}),
    ...(input.propertyPath ? { propertyPath: input.propertyPath } : {}),
    ...(input.responseStatusCode ? { responseStatusCode: input.responseStatusCode } : {}),
    ...(input.mediaType ? { mediaType: input.mediaType } : {}),
    ...(input.keyword ? { keyword: input.keyword } : {}),
  });
}
