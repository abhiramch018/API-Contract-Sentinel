import type { HydratedDocument } from "mongoose";
import { mongoConnection } from "../database/mongoConnection";
import { AnalysisModel } from "../models/analysis";
import type { AnalysisDocument } from "../models/analysis";
import { AnalysisError } from "../services/analysis/analysisErrors";
import type {
  AnalysisListItem,
  AnalysisPage,
  AnalysisPersistenceInput,
  AnalysisRecord,
  AnalysisRepository,
} from "../services/analysis/analysisTypes";

function assertConnected(): void {
  if (!mongoConnection.isConnected()) {
    throw new AnalysisError("DATABASE_UNAVAILABLE");
  }
}

function mapRecord(
  document: HydratedDocument<AnalysisDocument>,
): AnalysisRecord {
  return {
    analysisId: document._id.toString(),
    oldSpecification: document.oldSpecification,
    newSpecification: document.newSpecification,
    compatibilityReport: document.compatibilityReport,
    consumerImpactReport: document.consumerImpactReport,
    summary: document.summary,
    ...(document.aiExplanation ? { aiExplanation: document.aiExplanation } : {}),
    aiStatus: document.aiStatus,
    aiDiagnostics: document.aiDiagnostics,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

function mapListItem(
  document: HydratedDocument<AnalysisDocument>,
): AnalysisListItem {
  return {
    analysisId: document._id.toString(),
    oldSpecification: document.oldSpecification,
    newSpecification: document.newSpecification,
    summary: document.summary,
    aiStatus: document.aiStatus,
    aiDiagnosticCount: document.aiDiagnostics.length,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  };
}

export const analysisRepository: AnalysisRepository = {
  assertAvailable: assertConnected,

  async create(input: AnalysisPersistenceInput): Promise<AnalysisRecord> {
    assertConnected();
    try {
      const document = await AnalysisModel.create(input);
      return mapRecord(document);
    } catch {
      if (!mongoConnection.isConnected()) throw new AnalysisError("DATABASE_UNAVAILABLE");
      throw new AnalysisError("ANALYSIS_PERSISTENCE_FAILED");
    }
  },

  async findById(analysisId: string): Promise<AnalysisRecord | null> {
    assertConnected();
    try {
      const document = await AnalysisModel.findById(analysisId).exec();
      if (!document) return null;
      return mapRecord(document);
    } catch {
      if (!mongoConnection.isConnected()) throw new AnalysisError("DATABASE_UNAVAILABLE");
      throw new AnalysisError("ANALYSIS_PERSISTENCE_FAILED");
    }
  },

  async list(skip: number, limit: number): Promise<AnalysisPage> {
    assertConnected();
    try {
      const [documents, total] = await Promise.all([
        AnalysisModel.find({})
          .select({
            compatibilityReport: 0,
            consumerImpactReport: 0,
            aiExplanation: 0,
            aiDiagnostics: 0,
          })
          .sort({ createdAt: -1, _id: -1 })
          .skip(skip)
          .limit(limit)
          .exec(),
        AnalysisModel.countDocuments({}).exec(),
      ]);
      return {
        items: documents.map((document) => mapListItem(document)),
        total,
      };
    } catch {
      if (!mongoConnection.isConnected()) throw new AnalysisError("DATABASE_UNAVAILABLE");
      throw new AnalysisError("ANALYSIS_PERSISTENCE_FAILED");
    }
  },
};
