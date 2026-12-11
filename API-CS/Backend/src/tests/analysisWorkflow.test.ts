import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { AnalysisModel } from "../models/analysis";
import { createMongoConnectionManager } from "../database/mongoConnection";
import { AnalysisError } from "../services/analysis/analysisErrors";
import { AiExplanationError } from "../services/ai-explanations/aiErrors";
import {
  createAnalysisService,
  type AnalysisServiceDependencies,
} from "../services/analysis/analysisService";
import type {
  AnalysisPage,
  AnalysisPersistenceInput,
  AnalysisRecord,
  AnalysisRepository,
} from "../services/analysis/analysisTypes";

const oldSpecification = {
  openapi: "3.1.0",
  info: { title: "Accounts", version: "1.0.0" },
  paths: {
    "/accounts/{id}": {
      get: {
        parameters: [{
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string" },
        }],
        responses: {
          "200": {
            description: "Account",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    email: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
};

const newSpecification = {
  ...oldSpecification,
  info: { title: "Accounts", version: "2.0.0" },
  paths: {
    "/accounts/{id}": {
      get: {
        ...oldSpecification.paths["/accounts/{id}"].get,
        responses: {
          "200": {
            description: "Account",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: { id: { type: "string" } },
                },
              },
            },
          },
        },
      },
    },
  },
};

const consumerManifests = [{
  consumerId: "web",
  name: "Web application",
  type: "FRONTEND",
  dependencies: [{
    method: "get",
    path: "/accounts/{id}",
    responseProperties: ["email"],
    responseStatusCode: "200",
    mediaType: "application/json",
  }],
}];

function createRequestBody() {
  return {
    oldSpecification,
    newSpecification,
    consumerManifests,
  };
}

class MemoryAnalysisRepository implements AnalysisRepository {
  readonly records: AnalysisRecord[] = [];
  connected = true;

  assertAvailable(): void {
    if (!this.connected) throw new AnalysisError("DATABASE_UNAVAILABLE");
  }

  async create(input: AnalysisPersistenceInput): Promise<AnalysisRecord> {
    this.assertAvailable();
    const record: AnalysisRecord = {
      ...structuredClone(input),
      analysisId: `507f1f77bcf86cd7994390${String(this.records.length).padStart(2, "0")}`,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    };
    this.records.unshift(record);
    return record;
  }

  async findById(analysisId: string): Promise<AnalysisRecord | null> {
    this.assertAvailable();
    return this.records.find((record) => record.analysisId === analysisId) ?? null;
  }

  async list(skip: number, limit: number): Promise<AnalysisPage> {
    this.assertAvailable();
    return {
      items: this.records.slice(skip, skip + limit).map((record) => ({
        analysisId: record.analysisId,
        oldSpecification: record.oldSpecification,
        newSpecification: record.newSpecification,
        summary: record.summary,
        aiStatus: record.aiStatus,
        aiDiagnosticCount: record.aiDiagnostics.length,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      })),
      total: this.records.length,
    };
  }
}

function createTestService(
  repository = new MemoryAnalysisRepository(),
  generateExplanation?: AnalysisServiceDependencies["generateExplanation"],
) {
  const explanationGenerator = generateExplanation ?? (async () => {
    throw new AiExplanationError("AI_PROVIDER_DISABLED");
  });
  return {
    repository,
    service: createAnalysisService({
      repository,
      generateExplanation: explanationGenerator,
    }),
  };
}

function createHttpApp(service: ReturnType<typeof createAnalysisService>) {
  return createApp({
    analysisService: service,
    isDatabaseConnected: () => true,
  });
}

describe("central analysis workflow", () => {
  it("validates specifications, detects breaking changes, classifies consumers, and persists the analysis", async () => {
    const { repository, service } = createTestService();
    const result = await service.create(createRequestBody());

    expect(result.summary.oldSpecification).toMatchObject({
      title: "Accounts",
      version: "1.0.0",
    });
    expect(result.summary.newSpecification.version).toBe("2.0.0");
    expect(result.compatibilityReport.summary.breakingChanges).toBeGreaterThan(0);
    expect(result.compatibilityReport.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({
        code: "RESPONSE_PROPERTY_REMOVED",
        severity: "BREAKING",
        propertyPath: "email",
      }),
    ]));
    expect(result.consumerImpactReport.impacts).toEqual([
      expect.objectContaining({
        consumerId: "web",
        impactLevel: "DIRECT_IMPACT",
      }),
    ]);
    expect(result.aiStatus).toBe("DISABLED");
    expect(repository.records).toHaveLength(1);
    expect(repository.records[0]?.oldSpecification).not.toHaveProperty("document");
  });

  it.each([
    ["oldSpecification", { openapi: "3.1.0", info: {}, paths: {} }],
    ["newSpecification", { openapi: "3.0.0", info: {}, paths: {} }],
  ] as const)("rejects an invalid %s without writing a partial record", async (field, invalid) => {
    const { repository, service } = createTestService();
    const body = createRequestBody();
    const input = { ...body, [field]: invalid };

    await expect(service.create(input)).rejects.toMatchObject({
      code: "INVALID_OPENAPI_SPECIFICATION",
    });
    expect(repository.records).toHaveLength(0);
  });

  it("rejects malformed or duplicate consumer manifests without persisting", async () => {
    const { repository, service } = createTestService();
    await expect(service.create({
      ...createRequestBody(),
      consumerManifests: [{ consumerId: "incomplete" }],
    })).rejects.toMatchObject({ code: "INVALID_ANALYSIS_REQUEST" });
    await expect(service.create({
      ...createRequestBody(),
      consumerManifests: [consumerManifests[0], consumerManifests[0]],
    })).rejects.toMatchObject({ code: "INVALID_CONSUMER_MANIFESTS" });
    expect(repository.records).toHaveLength(0);
  });

  it("does not accept client-supplied deterministic reports as trusted input", async () => {
    const { repository, service } = createTestService();
    await expect(service.create({
      ...createRequestBody(),
      compatibilityReport: { summary: { breakingChanges: 999 } },
    })).rejects.toMatchObject({ code: "INVALID_ANALYSIS_REQUEST" });
    expect(repository.records).toHaveLength(0);
  });

  it("persists deterministic analysis with a sanitized status when AI is unavailable", async () => {
    const { repository, service } = createTestService(
      new MemoryAnalysisRepository(),
      async () => {
        throw new AiExplanationError("AI_PROVIDER_UNAVAILABLE");
      },
    );
    const result = await service.create(createRequestBody());

    expect(result.aiStatus).toBe("UNAVAILABLE");
    expect(result.aiDiagnostics).toEqual([{
      code: "AI_PROVIDER_UNAVAILABLE",
      message: "The AI provider is temporarily unavailable.",
    }]);
    expect(repository.records).toHaveLength(1);
    expect(repository.records[0]?.compatibilityReport.summary.breakingChanges).toBeGreaterThan(0);
  });

  it("records recognized AI provider failures as unavailable without losing deterministic findings", async () => {
    const { repository, service } = createTestService(
      new MemoryAnalysisRepository(),
      async () => {
        throw new AiExplanationError("AI_MODEL_UNAVAILABLE");
      },
    );
    const result = await service.create(createRequestBody());
    expect(result.aiStatus).toBe("UNAVAILABLE");
    expect(result.aiDiagnostics[0]?.code).toBe("AI_MODEL_UNAVAILABLE");
    expect(repository.records[0]?.compatibilityReport.findings).toHaveLength(
      result.compatibilityReport.findings.length,
    );
  });

  it("persists deterministic reports when generated AI output is invalid", async () => {
    const { repository, service } = createTestService(
      new MemoryAnalysisRepository(),
      async () => {
        throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT");
      },
    );
    const result = await service.create(createRequestBody());
    expect(result.aiStatus).toBe("FAILED");
    expect(result.aiDiagnostics[0]?.code).toBe("AI_INVALID_MODEL_OUTPUT");
    expect(repository.records).toHaveLength(1);
    expect(result.compatibilityReport.summary.breakingChanges).toBeGreaterThan(0);
  });

  it("fails closed when the database disconnects and writes nothing", async () => {
    const repository = new MemoryAnalysisRepository();
    repository.connected = false;
    const { service } = createTestService(repository);

    await expect(service.create(createRequestBody())).rejects.toMatchObject({
      code: "DATABASE_UNAVAILABLE",
    });
    expect(repository.records).toHaveLength(0);
  });

  it("retrieves saved analyses and returns not-found for absent IDs", async () => {
    const { repository, service } = createTestService();
    const created = await service.create(createRequestBody());

    await expect(service.getById(created.analysisId)).resolves.toMatchObject({
      analysisId: created.analysisId,
      compatibilityReport: created.compatibilityReport,
    });
    await expect(service.getById("507f1f77bcf86cd799439099"))
      .rejects.toMatchObject({ code: "ANALYSIS_NOT_FOUND" });
    expect(repository.records).toHaveLength(1);
  });

  it("validates IDs and paginates with a maximum page size", async () => {
    const { service } = createTestService();
    await service.create(createRequestBody());
    await service.create(createRequestBody());
    await service.create(createRequestBody());
    await expect(service.getById("not-an-object-id"))
      .rejects.toMatchObject({ code: "INVALID_ANALYSIS_ID" });
    await expect(service.list({ limit: "101" }))
      .rejects.toMatchObject({ code: "INVALID_PAGINATION" });
    await expect(service.list({ "limit[$gt]": "1" }))
      .rejects.toMatchObject({ code: "INVALID_PAGINATION" });
    await expect(service.list({ page: "2", limit: "1" })).resolves.toMatchObject({
      items: [{ analysisId: "507f1f77bcf86cd799439001" }],
      pagination: { page: 2, limit: 1, total: 3, totalPages: 3 },
    });
  });

  it("serves create, get, and list endpoints using server-generated reports", async () => {
    const { repository, service } = createTestService();
    const app = createHttpApp(service);
    const created = await request(app)
      .post("/api/analyses")
      .set("Origin", "http://localhost:3000")
      .send(createRequestBody());
    expect(created.status).toBe(201);
    expect(created.headers["access-control-allow-origin"]).toBe("*");
    expect(created.body).toMatchObject({
      success: true,
      summary: { compatibility: { breakingChanges: 1 } },
      aiStatus: "DISABLED",
    });
    expect(created.body).not.toHaveProperty("oldSpecification.document");

    const retrieved = await request(app).get(`/api/analyses/${created.body.analysisId}`);
    expect(retrieved.status).toBe(200);
    expect(retrieved.body.analysis.compatibilityReport.summary.breakingChanges).toBe(1);

    const listed = await request(app).get("/api/analyses?page=1&limit=1");
    expect(listed.status).toBe(200);
    expect(listed.body.pagination).toMatchObject({ page: 1, limit: 1, total: 1 });
    expect(listed.body.items[0]).not.toHaveProperty("compatibilityReport");

    const malformedId = await request(app).get("/api/analyses/not-an-id");
    expect(malformedId.status).toBe(400);
    const missingAnalysis = await request(app).get("/api/analyses/507f1f77bcf86cd799439099");
    expect(missingAnalysis.status).toBe(404);
    const invalidQuery = await request(app).get("/api/analyses?limit=999");
    expect(invalidQuery.status).toBe(400);

    const oversized = await request(app)
      .post("/api/analyses")
      .send({ ...createRequestBody(), extra: "x".repeat(2 * 1024 * 1024) });
    expect(oversized.status).toBe(413);
    expect(oversized.body.error.code).toBe("PAYLOAD_TOO_LARGE");
    expect(repository.records).toHaveLength(1);
  });
});

describe("MongoDB lifecycle manager and model", () => {
  it("deduplicates concurrent connects and tracks disconnects", async () => {
    let state = 0;
    let connectCount = 0;
    let disconnectCount = 0;
    const manager = createMongoConnectionManager({
      readyState: () => state,
      async connect(uri) {
        expect(uri).toBe("mongodb://test.local/isolated");
        connectCount += 1;
        await Promise.resolve();
        state = 1;
      },
      async disconnect() {
        disconnectCount += 1;
        state = 0;
      },
      listenForErrors: vi.fn(),
    });

    await Promise.all([
      manager.connect("mongodb://test.local/isolated"),
      manager.connect("mongodb://test.local/isolated"),
    ]);
    expect(connectCount).toBe(1);
    expect(manager.status()).toBe("connected");
    await manager.disconnect();
    expect(disconnectCount).toBe(1);
    expect(manager.status()).toBe("disconnected");
  });

  it("fails safely when URI is absent or a connection attempt fails", async () => {
    const failedManager = createMongoConnectionManager({
      readyState: () => 0,
      async connect() {
        throw new Error("mongodb://user:password@secret-host");
      },
      async disconnect() {},
      listenForErrors: vi.fn(),
    });
    await expect(failedManager.connect(undefined)).rejects.toMatchObject({
      message: "MONGODB_URI is not configured.",
    });
    await expect(failedManager.connect("mongodb://user:password@secret-host"))
      .rejects.toMatchObject({
        message: "MongoDB connection could not be established.",
      });
  });

  it("validates persisted summaries and report consistency with the Mongoose schema", async () => {
    const { repository, service } = createTestService();
    await service.create(createRequestBody());
    const record = repository.records[0];
    if (!record) throw new Error("Expected the isolated repository to persist the analysis.");
    const {
      analysisId: _analysisId,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      ...storedFields
    } = record;

    await expect(new AnalysisModel(storedFields).validate()).resolves.toBeUndefined();
    const invalid = structuredClone(storedFields);
    invalid.compatibilityReport.summary.totalFindings += 1;
    await expect(new AnalysisModel(invalid).validate()).rejects.toThrow();
  });
});
