import type { CompatibilityReport } from "../compatibility/types";
import type { ConsumerImpactReport } from "../consumer-impact/types";
import type { FindingExplanation } from "./findingExplanations";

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

export interface AnalysisPersistenceInput {
  oldSpecification: AnalysisSpecificationMetadata;
  newSpecification: AnalysisSpecificationMetadata;
  compatibilityReport: CompatibilityReport;
  consumerImpactReport: ConsumerImpactReport;
  findingExplanations: FindingExplanation[];
  summary: AnalysisSummary;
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
  findingExplanations: FindingExplanation[];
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
