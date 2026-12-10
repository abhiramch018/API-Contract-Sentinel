export type OpenApiErrorCode =
  | "EMPTY_INPUT"
  | "INVALID_JSON"
  | "INVALID_YAML"
  | "INVALID_DOCUMENT"
  | "MISSING_OPENAPI_VERSION"
  | "UNSUPPORTED_OPENAPI_VERSION"
  | "MISSING_REQUIRED_FIELD"
  | "INVALID_PATH"
  | "INVALID_OPERATION"
  | "INVALID_REFERENCE"
  | "VALIDATION_FAILED";

export interface OpenApiValidationDetail {
  path: string;
  message: string;
}

export interface OpenApiDocumentSummary {
  title?: string;
  version?: string;
  openapiVersion: string;
  pathCount: number;
  operationCount: number;
}

export interface OpenApiValidationResult extends OpenApiDocumentSummary {
  document: Record<string, unknown>;
}

export class OpenApiValidationError extends Error {
  constructor(
    public readonly code: OpenApiErrorCode,
    message: string,
    public readonly statusCode = 400,
    public readonly details?: OpenApiValidationDetail[],
  ) {
    super(message);
    this.name = "OpenApiValidationError";
  }
}
