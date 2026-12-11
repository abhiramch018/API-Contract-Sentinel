import type { CompatibilityReport } from "../compatibility/types";
import type { ConsumerImpactReport } from "../consumer-impact/types";
import type { AiExplanationReport } from "../ai-explanations/types";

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

export interface AnalysisPersistenceInput {
  oldSpecification: AnalysisSpecificationMetadata;
  newSpecification: AnalysisSpecificationMetadata;
  compatibilityReport: CompatibilityReport;
  consumerImpactReport: ConsumerImpactReport;
  summary: AnalysisSummary;
  aiExplanation?: AiExplanationReport;
  aiStatus: AnalysisAiStatus;
  aiDiagnostics: AnalysisAiDiagnostic[];
}

export interface AnalysisRecord extends AnalysisPersistenceInput {
  analysisId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AnalysisListItem {
  analysisId: string;
  oldSpecification: AnalysisSpecificationMetadata;
  newSpecification: AnalysisSpecificationMetadata;
  summary: AnalysisSummary;
  aiStatus: AnalysisAiStatus;
  aiDiagnosticCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AnalysisPage {
  items: AnalysisListItem[];
  total: number;
}

export interface AnalysisRepository {
  assertAvailable(): void;
  create(input: AnalysisPersistenceInput): Promise<AnalysisRecord>;
  findById(analysisId: string): Promise<AnalysisRecord | null>;
  list(skip: number, limit: number): Promise<AnalysisPage>;
}

export interface AnalysisCreateResponse {
  analysisId: string;
  summary: AnalysisSummary;
  compatibilityReport: CompatibilityReport;
  consumerImpactReport: ConsumerImpactReport;
  aiExplanation?: AiExplanationReport;
  aiStatus: AnalysisAiStatus;
  aiDiagnostics: AnalysisAiDiagnostic[];
  createdAt: Date;
}

export interface AnalysisListResponse {
  items: AnalysisListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}
