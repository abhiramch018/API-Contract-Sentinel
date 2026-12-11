export type AnalysisErrorCode =
  | "INVALID_ANALYSIS_REQUEST"
  | "INVALID_OPENAPI_SPECIFICATION"
  | "INVALID_CONSUMER_MANIFESTS"
  | "INVALID_ANALYSIS_ID"
  | "ANALYSIS_NOT_FOUND"
  | "INVALID_PAGINATION"
  | "DATABASE_UNAVAILABLE"
  | "ANALYSIS_PERSISTENCE_FAILED";

export interface AnalysisErrorDetail {
  path: string;
  code: string;
  message: string;
}

const statusByCode: Record<AnalysisErrorCode, number> = {
  INVALID_ANALYSIS_REQUEST: 400,
  INVALID_OPENAPI_SPECIFICATION: 400,
  INVALID_CONSUMER_MANIFESTS: 400,
  INVALID_ANALYSIS_ID: 400,
  ANALYSIS_NOT_FOUND: 404,
  INVALID_PAGINATION: 400,
  DATABASE_UNAVAILABLE: 503,
  ANALYSIS_PERSISTENCE_FAILED: 503,
};

const messageByCode: Record<AnalysisErrorCode, string> = {
  INVALID_ANALYSIS_REQUEST: "The analysis request is invalid.",
  INVALID_OPENAPI_SPECIFICATION: "An OpenAPI specification could not be validated.",
  INVALID_CONSUMER_MANIFESTS: "One or more consumer manifests are invalid.",
  INVALID_ANALYSIS_ID: "The analysis ID is invalid.",
  ANALYSIS_NOT_FOUND: "The requested analysis was not found.",
  INVALID_PAGINATION: "The pagination parameters are invalid.",
  DATABASE_UNAVAILABLE: "The analysis database is unavailable.",
  ANALYSIS_PERSISTENCE_FAILED: "The analysis could not be saved or retrieved.",
};

export class AnalysisError extends Error {
  public readonly statusCode: number;
  public readonly message: string;

  constructor(
    public readonly code: AnalysisErrorCode,
    public readonly details: readonly AnalysisErrorDetail[] = [],
  ) {
    super(messageByCode[code]);
    this.name = "AnalysisError";
    this.message = messageByCode[code];
    this.statusCode = statusByCode[code];
  }
}
