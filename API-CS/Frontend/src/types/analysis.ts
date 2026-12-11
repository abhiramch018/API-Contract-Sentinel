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

export type OpenApiDocument = Record<string, unknown>;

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

export type ConsumerType = "FRONTEND" | "MOBILE" | "BACKEND" | "EXTERNAL_PARTNER";
export type ParameterLocation = "path" | "query" | "header" | "cookie";

export interface ConsumerRequestParameter {
  name: string;
  in: ParameterLocation;
}

export interface ConsumerDependency {
  method: HttpMethod;
  path: string;
  requestParameters?: ConsumerRequestParameter[];
  requestBodyProperties?: string[];
  responseProperties?: string[];
  responseStatusCode?: string;
  mediaType?: string;
}

export interface ConsumerManifest {
  consumerId: string;
  name: string;
  type: ConsumerType;
  description?: string;
  dependencies: ConsumerDependency[];
}

export type ConsumerImpactLevel =
  | "DIRECT_IMPACT"
  | "POSSIBLE_IMPACT"
  | "NO_KNOWN_IMPACT";

export interface AffectedOperation {
  method: Uppercase<HttpMethod>;
  path: string;
}

export interface ConsumerImpactDetail {
  findingId: string;
  propertyPath?: string;
  parameterName?: string;
  parameterIn?: string;
  responseStatusCode?: string;
  mediaType?: string;
}

export interface ConsumerImpact {
  consumerId: string;
  consumerName: string;
  impactLevel: ConsumerImpactLevel;
  findingIds: string[];
  affectedOperations: AffectedOperation[];
  explanations: string[];
  affectedDetails: ConsumerImpactDetail[];
}

export interface ConsumerImpactDiagnostic {
  id: string;
  code: "COMPATIBILITY_DIAGNOSTIC_UNMAPPED";
  compatibilityDiagnosticId: string;
  message: string;
  affectedConsumerIds: string[];
}

export interface ConsumerImpactReport {
  summary: {
    totalConsumers: number;
    directlyImpacted: number;
    possiblyImpacted: number;
    noKnownImpact: number;
  };
  impacts: ConsumerImpact[];
  diagnostics: ConsumerImpactDiagnostic[];
}

export type AiModelPriority = "REQUIRED" | "RECOMMENDED" | "OPTIONAL";
export type AiRecommendationCategory =
  | "REQUEST"
  | "RESPONSE"
  | "CONSUMER"
  | "TESTING"
  | "ROLLOUT"
  | "GENERAL";

export interface AiFindingExplanation {
  findingId: string;
  ruleCode: CompatibilityRuleCode;
  explanation: string;
  technicalImpact: string;
  likelyFailureScenario: string;
  recommendedAction: string;
  confidence: string;
}

export interface AiConsumerExplanation {
  consumerId: string;
  existingImpactLevel: ConsumerImpactLevel;
  affectedDependencies: string[];
  explanation: string;
  recommendedActions: string[];
}

export interface AiModelMigrationRecommendation {
  relatedFindingIds: string[];
  priority: AiModelPriority;
  category: AiRecommendationCategory;
  title: string;
  description: string;
  implementationGuidance: string;
  rationale: string;
}

export interface AiExplanationDiagnostic {
  code: string;
  message: string;
}

export interface AiExplanationReport {
  explanationId: string;
  generatedAt: string;
  provider: string;
  model: string;
  overallSummary: {
    explanation: string;
    impact: "BREAKING_CHANGES_DETECTED" | "NO_BREAKING_CHANGES_DETECTED";
    breakingFindingCount: number;
    directlyImpactedConsumerCount: number;
    possiblyImpactedConsumerCount: number;
    noKnownImpactConsumerCount: number;
    consumerImpactReportProvided: boolean;
    remediationPriorities: string[];
    knownUncertainties: string[];
  };
  liveValidation?: {
    validationId: string;
    overallStatus: "PASS" | "FAIL" | "WARNING";
    actualStatusCode: number;
    checks: {
      total: number;
      passed: number;
      failed: number;
      warnings: number;
    };
  };
  findingExplanations: AiFindingExplanation[];
  consumerExplanations: AiConsumerExplanation[];
  migrationRecommendations: AiModelMigrationRecommendation[];
  uncertainties: string[];
  diagnostics: AiExplanationDiagnostic[];
  usageEstimate: {
    inputCharacters: number;
    estimatedInputTokens: number;
    maximumOutputTokens: number;
    tokenEstimateMethod: "CHARACTER_HEURISTIC";
  };
}

export type AnalysisAiStatus = "DISABLED" | "GENERATED" | "UNAVAILABLE" | "FAILED";

export interface AnalysisSpecificationMetadata {
  title: string;
  version: string;
  openapiVersion: string;
  pathCount: number;
  operationCount: number;
}

export interface AnalysisSummary {
  oldSpecification: AnalysisSpecificationMetadata;
  newSpecification: AnalysisSpecificationMetadata;
  compatibility: CompatibilityReport["summary"];
  consumerImpact: ConsumerImpactReport["summary"];
}

export interface AnalysisAiDiagnostic {
  code: string;
  message: string;
}

export interface AnalysisRecord {
  analysisId: string;
  oldSpecification: AnalysisSpecificationMetadata;
  newSpecification: AnalysisSpecificationMetadata;
  compatibilityReport: CompatibilityReport;
  consumerImpactReport: ConsumerImpactReport;
  summary: AnalysisSummary;
  aiExplanation?: AiExplanationReport;
  aiStatus: AnalysisAiStatus;
  aiDiagnostics: AnalysisAiDiagnostic[];
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

export interface AnalysisListItem {
  analysisId: string;
  oldSpecification: AnalysisSpecificationMetadata;
  newSpecification: AnalysisSpecificationMetadata;
  summary: AnalysisSummary;
  aiStatus: AnalysisAiStatus;
  aiDiagnosticCount: number;
  createdAt: string;
  updatedAt: string;
  isDemo?: boolean;
}

export interface AnalysisListResponse {
  success: boolean;
  items: AnalysisListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface AnalysisCreateRequest {
  oldSpecification: OpenApiDocument;
  newSpecification: OpenApiDocument;
  consumerManifests: ConsumerManifest[];
}

export interface AnalysisCreateResponse {
  success: boolean;
  analysisId: string;
  summary: AnalysisSummary;
  compatibilityReport: CompatibilityReport;
  consumerImpactReport: ConsumerImpactReport;
  aiExplanation?: AiExplanationReport;
  aiStatus: AnalysisAiStatus;
  aiDiagnostics: AnalysisAiDiagnostic[];
  createdAt: string;
}

export interface AnalysisGetResponse {
  success: boolean;
  analysis: AnalysisRecord;
}

export interface HealthResponse {
  success: boolean;
  server: { status: string };
  database: { status: "connected" | "disconnected" | string };
  timestamp: string;
}

export interface OpenApiValidationResponse {
  success: boolean;
  format?: "json" | "yaml";
  openapiVersion?: string;
  title?: string;
  version?: string;
  pathCount?: number;
  operationCount?: number;
  document?: OpenApiDocument;
}

export interface ApiErrorDetail {
  path?: string;
  code?: string;
  message: string;
}

export interface ApiErrorPayload {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
}
