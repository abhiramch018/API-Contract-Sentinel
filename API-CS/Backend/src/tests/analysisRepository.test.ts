import mongoose from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { mongoConnection } from "../database/mongoConnection";
import { AnalysisModel, type AnalysisDocument } from "../models/analysis";
import { analysisRepository } from "../repositories/analysisRepository";
import { createAnalysisService } from "../services/analysis/analysisService";
import type {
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

function createDocument(id: string): HydratedDocument<AnalysisDocument> {
  const document = new AnalysisModel({
    _id: new mongoose.Types.ObjectId(id),
    oldSpecification: specification,
    newSpecification: summary.newSpecification,
    compatibilityReport,
    consumerImpactReport,
    findingExplanations: [],
    summary,
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  });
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
  it("derives explanations when reading a legacy analysis without stored explanation data", async () => {
    const document = createDocument("507f1f77bcf86cd799439004");
    document.set("findingExplanations", undefined);
    const query = AnalysisModel.findById("507f1f77bcf86cd799439004");
    vi.spyOn(query, "exec").mockResolvedValue(document);
    vi.spyOn(AnalysisModel, "findById").mockReturnValue(query);
    vi.spyOn(mongoConnection, "isConnected").mockReturnValue(true);
    const response = await request(createAppWithDatabaseRepository())
      .get("/api/analyses/507f1f77bcf86cd799439004");

    expect(response.status).toBe(200);
    expect(response.body.analysis.findingExplanations).toEqual([]);
  });

  it("rebuilds legacy finding explanations without reusing synthesized JSON Pointers", async () => {
    const document = createDocument("507f1f77bcf86cd799439005");
    const legacyFinding = {
      id: "legacy-response-removed",
      code: "RESPONSE_REMOVED",
      severity: "BREAKING",
      path: "/accounts",
      method: "get",
      location: "response",
      description: "Response status '404' was removed.",
      responseStatusCode: "404",
      oldValue: "404",
      newValue: null,
    } as const;
    document.set("compatibilityReport", {
      summary: { totalFindings: 1, breakingChanges: 1, nonBreakingChanges: 0 },
      findings: [legacyFinding],
      diagnostics: [],
    });
    document.set("findingExplanations", [{
      findingId: legacyFinding.id,
      problemSummary: legacyFinding.description,
      changeLocation: { jsonPointer: "/paths/~1accounts/get/responses/404" },
      before: { available: true, value: "404" },
      after: { available: true, value: null },
      whyItMatters: "Old persisted text.",
      potentialImpact: "Old persisted text.",
      recommendedAction: "Old persisted text.",
      ruleReference: { id: "RESPONSE_REMOVED", classification: "BREAKING" },
    }]);
    const query = AnalysisModel.findById("507f1f77bcf86cd799439005");
    vi.spyOn(query, "exec").mockResolvedValue(document);
    vi.spyOn(AnalysisModel, "findById").mockReturnValue(query);
    vi.spyOn(mongoConnection, "isConnected").mockReturnValue(true);

    const response = await request(createAppWithDatabaseRepository())
      .get("/api/analyses/507f1f77bcf86cd799439005");

    expect(response.status).toBe(200);
    expect(response.body.analysis.findingExplanations[0]).toMatchObject({
      findingId: legacyFinding.id,
      changeLocation: {
        endpoint: "GET /accounts",
        approximate: true,
      },
      before: { available: true, value: "404" },
      after: { available: true, value: null },
      ruleReference: { id: "RESPONSE_REMOVED", classification: "BREAKING" },
    });
    expect(response.body.analysis.findingExplanations[0].changeLocation)
      .not.toHaveProperty("jsonPointer");
  });

  it("returns persisted history without exposing full finding reports", async () => {
    const findQuery = stubDatabaseQueries([
      createDocument("507f1f77bcf86cd799439001"),
    ], 1);
    const response = await request(createAppWithDatabaseRepository())
      .get("/api/analyses?page=1&limit=20");

    expect(response.status).toBe(200);
    expect(response.body.items).toMatchObject([{
      analysisId: "507f1f77bcf86cd799439001",
      summary: { compatibility: { totalFindings: 0 } },
    }]);
    expect(response.body.items[0]).not.toHaveProperty("findingExplanations");
    expect(findQuery.projection()).toHaveProperty("findingExplanations", 0);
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
    const selectedDocument = createDocument("507f1f77bcf86cd799439003");
    const findQuery = stubDatabaseQueries([selectedDocument], 3);
    const skip = vi.spyOn(findQuery, "skip");
    const limit = vi.spyOn(findQuery, "limit");
    const response = await request(createAppWithDatabaseRepository())
      .get("/api/analyses?page=2&limit=1");

    expect(response.status).toBe(200);
    expect(response.body.items).toMatchObject([{
      analysisId: "507f1f77bcf86cd799439003",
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
