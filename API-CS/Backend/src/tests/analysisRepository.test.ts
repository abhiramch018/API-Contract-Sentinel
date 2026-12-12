import mongoose from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { mongoConnection } from "../database/mongoConnection";
import { AnalysisModel, type AnalysisDocument } from "../models/analysis";
import { analysisRepository } from "../repositories/analysisRepository";
import { createAnalysisService } from "../services/analysis/analysisService";
import type {
  AnalysisAiDiagnostic,
  AnalysisSpecificationMetadata,
  AnalysisSummary,
} from "../services/analysis/analysisTypes";
import type { CompatibilityReport } from "../services/compatibility/types";
import type { ConsumerImpactReport } from "../services/consumer-impact/types";
import type { HydratedDocument } from "mongoose";

const specification: AnalysisSpecificationMetadata = {
  title: "Accounts",
  version: "1.0.0",
  openapiVersion: "3.1.0",
  pathCount: 0,
  operationCount: 0,
};

const compatibilityReport: CompatibilityReport = {
  summary: { totalFindings: 0, breakingChanges: 0, nonBreakingChanges: 0 },
  findings: [],
  diagnostics: [],
};

const consumerImpactReport: ConsumerImpactReport = {
  summary: {
    totalConsumers: 0,
    directlyImpacted: 0,
    possiblyImpacted: 0,
    noKnownImpact: 0,
  },
  impacts: [],
  diagnostics: [],
};

const summary: AnalysisSummary = {
  oldSpecification: specification,
  newSpecification: { ...specification, version: "2.0.0" },
  compatibility: compatibilityReport.summary,
  consumerImpact: consumerImpactReport.summary,
};

function createDocument(
  id: string,
  aiDiagnostics: AnalysisAiDiagnostic[] | undefined,
): HydratedDocument<AnalysisDocument> {
  const document = new AnalysisModel({
    _id: new mongoose.Types.ObjectId(id),
    oldSpecification: specification,
    newSpecification: summary.newSpecification,
    compatibilityReport,
    consumerImpactReport,
    summary,
    aiStatus: aiDiagnostics ? "FAILED" : "DISABLED",
    aiDiagnostics: aiDiagnostics ?? [],
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  });
  if (!aiDiagnostics) document.set("aiDiagnostics", undefined);
  return document;
}

function stubDatabaseQueries(
  documents: HydratedDocument<AnalysisDocument>[],
  total: number,
) {
  vi.spyOn(mongoConnection, "isConnected").mockReturnValue(true);
  const findQuery = AnalysisModel.find({});
  const countQuery = AnalysisModel.countDocuments({});
  vi.spyOn(findQuery, "exec").mockResolvedValue(documents);
  vi.spyOn(countQuery, "exec").mockResolvedValue(total);
  vi.spyOn(AnalysisModel, "find").mockReturnValue(findQuery);
  vi.spyOn(AnalysisModel, "countDocuments").mockReturnValue(countQuery);
  return findQuery;
}

function createAppWithDatabaseRepository() {
  return createApp({
    analysisService: createAnalysisService({ repository: analysisRepository }),
    isDatabaseConnected: () => true,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("analysis history repository", () => {
  it("returns HTTP 200 and a diagnostic count without exposing diagnostic details", async () => {
    const diagnostics = [{
      code: "AI_PROVIDER_UNAVAILABLE",
      message: "The AI provider is temporarily unavailable.",
    }];
    const findQuery = stubDatabaseQueries([
      createDocument("507f1f77bcf86cd799439001", diagnostics),
    ], 1);
    const response = await request(createAppWithDatabaseRepository())
      .get("/api/analyses?page=1&limit=20");

    expect(response.status).toBe(200);
    expect(response.body.items).toMatchObject([{
      analysisId: "507f1f77bcf86cd799439001",
      aiDiagnosticCount: 1,
    }]);
    expect(response.body.items[0]).not.toHaveProperty("aiDiagnostics");
    expect(findQuery.projection()).not.toHaveProperty("aiDiagnostics", 0);
  });

  it("returns zero diagnostic count when a legacy analysis has no diagnostics field", async () => {
    stubDatabaseQueries([
      createDocument("507f1f77bcf86cd799439002", undefined),
    ], 1);
    const response = await request(createAppWithDatabaseRepository())
      .get("/api/analyses?page=1&limit=20");

    expect(response.status).toBe(200);
    expect(response.body.items).toMatchObject([{
      analysisId: "507f1f77bcf86cd799439002",
      aiDiagnosticCount: 0,
    }]);
    expect(response.body.items[0]).not.toHaveProperty("aiDiagnostics");
  });

  it("returns an empty history successfully", async () => {
    stubDatabaseQueries([], 0);
    const response = await request(createAppWithDatabaseRepository())
      .get("/api/analyses?page=1&limit=20");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      items: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    });
  });

  it("preserves pagination and includes the selected existing analysis", async () => {
    const selectedDocument = createDocument("507f1f77bcf86cd799439003", []);
    const findQuery = stubDatabaseQueries([selectedDocument], 3);
    const skip = vi.spyOn(findQuery, "skip");
    const limit = vi.spyOn(findQuery, "limit");
    const response = await request(createAppWithDatabaseRepository())
      .get("/api/analyses?page=2&limit=1");

    expect(response.status).toBe(200);
    expect(response.body.items).toMatchObject([{
      analysisId: "507f1f77bcf86cd799439003",
      aiDiagnosticCount: 0,
    }]);
    expect(response.body.pagination).toMatchObject({
      page: 2,
      limit: 1,
      total: 3,
      totalPages: 3,
    });
    expect(skip).toHaveBeenCalledWith(1);
    expect(limit).toHaveBeenCalledWith(1);
  });
});
