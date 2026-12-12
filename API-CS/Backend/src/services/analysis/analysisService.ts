import { compareApiContracts } from "../compatibility/compatibilityEngine";
import type { CompatibilityReport } from "../compatibility/types";
import {
  analyzeConsumerImpact,
  validateConsumerManifests,
} from "../consumer-impact/consumerImpactEngine";
import { ConsumerManifestValidationError } from "../consumer-impact/types";
import type { ConsumerImpactReport } from "../consumer-impact/types";
import { OpenApiValidationError } from "../../types/openapi";
import { parseOpenApiSpecification } from "../openapi/openApiParser";
import { analysisRepository } from "../../repositories/analysisRepository";
import { AnalysisError } from "./analysisErrors";
import { parseAnalysisCreateRequest, parseAnalysisId, parseAnalysisListQuery } from "./analysisRequestSchema";
import { buildFindingExplanations } from "./findingExplanations";
import type {
  AnalysisCreateResponse,
  AnalysisListResponse,
  AnalysisPersistenceInput,
  AnalysisRecord,
  AnalysisRepository,
  AnalysisSpecificationMetadata,
  AnalysisSummary,
} from "./analysisTypes";

export interface AnalysisServiceDependencies {
  repository: AnalysisRepository;
}

function safeSpecificationDetails(
  field: "oldSpecification" | "newSpecification",
  error: unknown,
): Array<{ path: string; code: string; message: string }> {
  if (!(error instanceof OpenApiValidationError)) return [];
  return (error.details ?? []).slice(0, 100).map((detail) => ({
    path: `${field}.${detail.path}`.slice(0, 500),
    code: error.code,
    message: detail.message.slice(0, 300),
  }));
}

async function validateSpecification(
  field: "oldSpecification" | "newSpecification",
  input: unknown,
) {
  try {
    return await parseOpenApiSpecification(input);
  } catch (error) {
    throw new AnalysisError(
      "INVALID_OPENAPI_SPECIFICATION",
      safeSpecificationDetails(field, error),
    );
  }
}

function buildSummary(
  oldSpecification: Awaited<ReturnType<typeof parseOpenApiSpecification>>,
  newSpecification: Awaited<ReturnType<typeof parseOpenApiSpecification>>,
  compatibilityReport: CompatibilityReport,
  consumerImpactReport: ConsumerImpactReport,
): AnalysisSummary {
  const specificationMetadata = (
    specification: Awaited<ReturnType<typeof parseOpenApiSpecification>>,
  ): AnalysisSpecificationMetadata => {
    if (!specification.title || !specification.version) {
      throw new AnalysisError("INVALID_OPENAPI_SPECIFICATION");
    }
    return {
      title: specification.title,
      version: specification.version,
      openapiVersion: specification.openapiVersion,
      pathCount: specification.pathCount,
      operationCount: specification.operationCount,
    };
  };
  return {
    oldSpecification: specificationMetadata(oldSpecification),
    newSpecification: specificationMetadata(newSpecification),
    compatibility: compatibilityReport.summary,
    consumerImpact: consumerImpactReport.summary,
  };
}

function createResponse(record: AnalysisRecord): AnalysisCreateResponse {
  return {
    analysisId: record.analysisId,
    summary: record.summary,
    compatibilityReport: record.compatibilityReport,
    consumerImpactReport: record.consumerImpactReport,
    findingExplanations: record.findingExplanations,
    createdAt: record.createdAt,
  };
}

export function createAnalysisService(
  dependencies: AnalysisServiceDependencies = { repository: analysisRepository },
) {
  return {
    async create(input: unknown): Promise<AnalysisCreateResponse> {
      const request = parseAnalysisCreateRequest(input);
      dependencies.repository.assertAvailable();

      let consumerManifests: ReturnType<typeof validateConsumerManifests>;
      try {
        consumerManifests = validateConsumerManifests(request.consumerManifests);
      } catch (error) {
        if (error instanceof ConsumerManifestValidationError) {
          throw new AnalysisError(
            "INVALID_CONSUMER_MANIFESTS",
            error.issues.slice(0, 100).map((issue) => ({
              path: issue.path.slice(0, 500),
              code: issue.code.slice(0, 100),
              message: issue.message.slice(0, 300),
            })),
          );
        }
        throw error;
      }

      const oldSpecification = await validateSpecification(
        "oldSpecification",
        request.oldSpecification,
      );
      const newSpecification = await validateSpecification(
        "newSpecification",
        request.newSpecification,
      );
      const compatibilityReport = compareApiContracts(
        oldSpecification.document,
        newSpecification.document,
      );
      const consumerImpactReport = analyzeConsumerImpact(
        compatibilityReport,
        consumerManifests,
      );
      const summary = buildSummary(
        oldSpecification,
        newSpecification,
        compatibilityReport,
        consumerImpactReport,
      );
      const findingExplanations = buildFindingExplanations(compatibilityReport.findings);

      const persistenceInput: AnalysisPersistenceInput = {
        oldSpecification: summary.oldSpecification,
        newSpecification: summary.newSpecification,
        compatibilityReport,
        consumerImpactReport,
        findingExplanations,
        summary,
      };

      let stored: AnalysisRecord;
      try {
        stored = await dependencies.repository.create(persistenceInput);
      } catch (error) {
        if (error instanceof AnalysisError) throw error;
        throw new AnalysisError("ANALYSIS_PERSISTENCE_FAILED");
      }
      return createResponse(stored);
    },

    async getById(input: unknown): Promise<AnalysisRecord> {
      const analysisId = parseAnalysisId(input);
      dependencies.repository.assertAvailable();
      let record: AnalysisRecord | null;
      try {
        record = await dependencies.repository.findById(analysisId);
      } catch (error) {
        if (error instanceof AnalysisError) throw error;
        throw new AnalysisError("ANALYSIS_PERSISTENCE_FAILED");
      }
      if (!record) throw new AnalysisError("ANALYSIS_NOT_FOUND");
      return record;
    },

    async list(input: unknown): Promise<AnalysisListResponse> {
      const { page, limit } = parseAnalysisListQuery(input);
      dependencies.repository.assertAvailable();
      const skip = (page - 1) * limit;
      let result;
      try {
        result = await dependencies.repository.list(skip, limit);
      } catch (error) {
        if (error instanceof AnalysisError) throw error;
        throw new AnalysisError("ANALYSIS_PERSISTENCE_FAILED");
      }
      return {
        items: result.items,
        pagination: {
          page,
          limit,
          total: result.total,
          totalPages: Math.ceil(result.total / limit),
        },
      };
    },
  };
}

export const analysisService = createAnalysisService();
