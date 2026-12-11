import type { OpenApiDocument } from "../compatibility/types";

export type LiveHttpMethod = "get" | "post" | "put" | "patch" | "delete" | "head" | "options";
export type LiveCheckStatus = "PASS" | "FAIL" | "WARNING";
export type LiveCheckCategory =
  | "STATUS"
  | "CONTENT_TYPE"
  | "RESPONSE_HEADER"
  | "RESPONSE_BODY"
  | "RESPONSE_SCHEMA";
export type LiveExecutionStatus = "COMPLETED";
export type LiveOverallStatus = "PASS" | "FAIL" | "WARNING";

export type LiveScalar = string | number | boolean;
export type LiveParameterValue =
  | LiveScalar
  | readonly LiveScalar[]
  | Readonly<Record<string, LiveScalar>>;

export interface LiveAuthenticationCredential {
  username: string;
  password: string;
}

export type LiveCredential = string | LiveAuthenticationCredential;

export interface LiveValidationConfig {
  specification: OpenApiDocument;
  baseUrl: string;
  method: LiveHttpMethod;
  path: string;
  pathParameters: Readonly<Record<string, LiveParameterValue>>;
  queryParameters: Readonly<Record<string, LiveParameterValue>>;
  cookieParameters: Readonly<Record<string, LiveParameterValue>>;
  headers: Readonly<Record<string, string>>;
  body?: unknown;
  requestContentType?: string;
  credentials: Readonly<Record<string, LiveCredential>>;
}

export interface LiveValidationIssue {
  path: string;
  code: string;
  message: string;
}

export interface LiveValidationCheck {
  id: string;
  category: LiveCheckCategory;
  status: LiveCheckStatus;
  severity: "INFO" | "LOW" | "MEDIUM" | "HIGH";
  message: string;
  path?: string;
  expected?: string | number | boolean | null;
  actual?: string | number | boolean | null;
}

export interface LiveValidationDiagnostic {
  code: string;
  message: string;
  path?: string;
  severity: "WARNING" | "ERROR";
}

export interface LiveValidationReport {
  validationId: string;
  operation: {
    method: Uppercase<LiveHttpMethod>;
    path: string;
  };
  target: string;
  executionStatus: LiveExecutionStatus;
  overallStatus: LiveOverallStatus;
  startedAt: string;
  durationMs: number;
  actualStatusCode: number;
  expectedStatusCode?: string;
  actualContentType?: string;
  expectedContentTypes: string[];
  checks: LiveValidationCheck[];
  diagnostics: LiveValidationDiagnostic[];
  summary: {
    totalChecks: number;
    passed: number;
    failed: number;
    warnings: number;
  };
}

export type LiveValidationErrorCode =
  | "INVALID_INPUT"
  | "INVALID_SPECIFICATION"
  | "OPERATION_NOT_FOUND"
  | "INVALID_REQUEST_CONFIGURATION"
  | "MISSING_AUTHENTICATION"
  | "UNSUPPORTED_AUTH_CONFIGURATION"
  | "LIVE_VALIDATION_DISABLED"
  | "TARGET_REJECTED"
  | "DNS_RESOLUTION_FAILED"
  | "DNS_TIMEOUT"
  | "CONNECTION_FAILED"
  | "REQUEST_TIMEOUT"
  | "REQUEST_ABORTED"
  | "TLS_FAILURE"
  | "RESPONSE_TOO_LARGE"
  | "UNSUPPORTED_CONTENT_ENCODING"
  | "INVALID_RESPONSE"
  | "INTERNAL_ERROR";

export class LiveValidationError extends Error {
  constructor(
    public readonly code: LiveValidationErrorCode,
    message: string,
    public readonly statusCode: number,
    public readonly details?: readonly LiveValidationIssue[],
  ) {
    super(message);
    this.name = "LiveValidationError";
  }
}

export interface ResolvedParameter {
  readonly name: string;
  readonly location: "path" | "query" | "header" | "cookie";
  readonly required: boolean;
  readonly definition: Record<string, unknown>;
}

export interface ResolvedLiveOperation {
  readonly document: OpenApiDocument;
  readonly path: string;
  readonly method: LiveHttpMethod;
  readonly operation: Record<string, unknown>;
  readonly pathItem: Record<string, unknown>;
  readonly parameters: ReadonlyMap<string, ResolvedParameter>;
  readonly requestBody?: Record<string, unknown>;
  readonly responses: Record<string, unknown>;
}

export interface PreparedLiveRequest {
  readonly url: URL;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Buffer;
  readonly diagnostics: readonly LiveValidationDiagnostic[];
}

export interface ApprovedTarget {
  readonly url: URL;
  readonly addresses: readonly { address: string; family: 4 | 6 }[];
}

export interface LiveTransportRequest {
  readonly target: ApprovedTarget;
  readonly method: LiveHttpMethod;
  readonly pathAndQuery: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Buffer;
  readonly timeoutMs: number;
  readonly maxResponseBytes: number;
  readonly signal?: AbortSignal;
}

export interface LiveTransportResponse {
  readonly statusCode: number;
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly body: Buffer;
}
