export type HttpMethod =
  | "get"
  | "post"
  | "put"
  | "patch"
  | "delete"
  | "options"
  | "head"
  | "trace";

export type CompatibilityRuleCode =
  | "PATH_REMOVED"
  | "OPERATION_REMOVED"
  | "REQUEST_PARAMETER_REQUIRED"
  | "REQUIRED_PARAMETER_ADDED"
  | "REQUEST_BODY_REQUIRED"
  | "REQUIRED_REQUEST_PROPERTY_ADDED"
  | "RESPONSE_PROPERTY_REMOVED"
  | "RESPONSE_PROPERTY_TYPE_CHANGED"
  | "RESPONSE_REMOVED"
  | "RESPONSE_MEDIA_TYPE_REMOVED";

export type CompatibilityDiagnosticCode =
  | "UNSUPPORTED_SCHEMA_CONSTRUCT"
  | "UNRESOLVED_REFERENCE"
  | "EXTERNAL_REFERENCE"
  | "REFERENCE_CYCLE"
  | "MALFORMED_SCHEMA"
  | "UNANALYZED_REQUEST_CHANGE"
  | "UNANALYZED_RESPONSE_CHANGE"
  | "RESPONSE_SCHEMA_UNAVAILABLE"
  | "UNSUPPORTED_PATH_ITEM_REFERENCE";

export type CompatibilityLocation =
  | "path"
  | "operation"
  | "request-parameter"
  | "request-body"
  | "request-schema"
  | "response"
  | "response-schema";

export interface OpenApiDocument {
  [key: string]: unknown;
}

export interface CompatibilityFinding {
  id: string;
  code: CompatibilityRuleCode;
  severity: "BREAKING" | "NON_BREAKING";
  path: string;
  method?: HttpMethod;
  location: CompatibilityLocation;
  description: string;
  oldValue?: unknown;
  newValue?: unknown;
  parameterName?: string;
  parameterIn?: string;
  responseStatusCode?: string;
  mediaType?: string;
  propertyPath?: string;
  sourceLocation?: {
    oldJsonPointer?: string;
    newJsonPointer?: string;
  };
}

export interface CompatibilityDiagnostic {
  id: string;
  code: CompatibilityDiagnosticCode;
  path: string;
  message: string;
  method?: HttpMethod;
  location?: CompatibilityLocation;
  propertyPath?: string;
  responseStatusCode?: string;
  mediaType?: string;
  keyword?: string;
}

export interface CompatibilityReport {
  summary: {
    totalFindings: number;
    breakingChanges: number;
    nonBreakingChanges: number;
  };
  findings: CompatibilityFinding[];
  diagnostics: CompatibilityDiagnostic[];
}

export interface ComparisonContext {
  oldDocument: OpenApiDocument;
  newDocument: OpenApiDocument;
  findings: CompatibilityFinding[];
  diagnostics: CompatibilityDiagnostic[];
  findingKeys: Set<string>;
  diagnosticKeys: Set<string>;
}
