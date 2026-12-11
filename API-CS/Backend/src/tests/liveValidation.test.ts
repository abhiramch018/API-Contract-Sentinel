import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../app";
import { runLiveValidation } from "../services/live-validation/liveValidationEngine";
import { createLiveValidationRouter } from "../routes/liveValidationRoutes";
import type { LiveValidationSecurityMiddleware } from "../middleware/liveValidationSecurity";
import requestErrorHandler from "../middleware/requestErrorHandler";
import type {
  LiveTransportRequest,
  LiveTransportResponse,
} from "../services/live-validation/types";

function document() {
  return {
    openapi: "3.1.0",
    info: { title: "Live API", version: "1.0.0" },
    paths: {
      "/items/{id}": {
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "integer" } },
          { name: "unused", in: "query", required: false, schema: { type: "string" } },
        ],
        get: {
          parameters: [
            { name: "id", in: "path", required: true, schema: { type: "string" } },
            { name: "q", in: "query", required: true, schema: { type: "string" } },
          ],
          responses: {
            "200": {
              description: "Item",
              headers: {
                "X-Request-Count": {
                  required: true,
                  schema: { type: "integer", minimum: 1 },
                },
              },
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["id", "state", "details", "tags"],
                    properties: {
                      id: { type: "string" },
                      state: { type: "string", enum: ["active", "archived"] },
                      details: {
                        type: "object",
                        required: ["owner"],
                        properties: { owner: { type: "string", minLength: 2 } },
                      },
                      tags: { type: "array", items: { type: "string" } },
                    },
                    additionalProperties: false,
                  },
                },
              },
            },
            default: { description: "Default error" },
          },
        },
      },
    },
  };
}

function input(overrides: Record<string, unknown> = {}) {
  return {
    specification: document(),
    baseUrl: "https://api.example.test",
    method: "GET",
    path: "/items/{id}",
    pathParameters: { id: "item/7" },
    queryParameters: { q: "open items" },
    ...overrides,
  };
}

function response(
  body: unknown,
  options: {
    statusCode?: number;
    contentType?: string;
    headers?: Record<string, string>;
  } = {},
): LiveTransportResponse {
  return {
    statusCode: options.statusCode ?? 200,
    headers: {
      "content-type": options.contentType ?? "application/json; charset=utf-8",
      "x-request-count": "2",
      ...options.headers,
    },
    body: body === undefined ? Buffer.alloc(0) : Buffer.from(JSON.stringify(body)),
  };
}

function transport(
  result = response({
    id: "item/7",
    state: "active",
    details: { owner: "Sam" },
    tags: ["one"],
  }),
  capture?: (request: LiveTransportRequest) => void,
) {
  return async (request: LiveTransportRequest): Promise<LiveTransportResponse> => {
    capture?.(request);
    return result;
  };
}

const publicTargetPolicy = {
  allowedOrigins: new Set(["https://api.example.test"]),
  resolveHost: async () => [{ address: "8.8.8.8", family: 4 as const }],
};

describe("runLiveValidation", () => {
  it("resolves operations, applies operation parameter overrides, and safely builds requests", async () => {
    let captured: LiveTransportRequest | undefined;
    const report = await runLiveValidation(input(), {
      targetPolicy: publicTargetPolicy,
      transport: transport(undefined, (request) => { captured = request; }),
    });

    expect(report.overallStatus).toBe("PASS");
    expect(captured?.pathAndQuery).toBe("/items/item%2F7?q=open+items");
    expect(captured?.method).toBe("get");
    expect(report.operation).toEqual({ method: "GET", path: "/items/{id}" });
  });

  it("rejects absent paths, operations, invalid methods, and required parameters before transport", async () => {
    const run = (config: unknown) =>
      runLiveValidation(config, { targetPolicy: publicTargetPolicy, transport: transport() });

    await expect(run(input({ path: "/missing" }))).rejects.toMatchObject({
      code: "OPERATION_NOT_FOUND",
    });
    await expect(run(input({ method: "TRACE" }))).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(run(input({ pathParameters: {} }))).rejects.toMatchObject({
      code: "INVALID_REQUEST_CONFIGURATION",
    });
    await expect(run(input({ queryParameters: {} }))).rejects.toMatchObject({
      code: "INVALID_REQUEST_CONFIGURATION",
    });
  });

  it("accepts omitted optional parameters", async () => {
    await expect(
      runLiveValidation(input(), {
        targetPolicy: publicTargetPolicy,
        transport: transport(),
      }),
    ).resolves.toMatchObject({ overallStatus: "PASS" });
  });

  it("rejects injection in configured request headers", async () => {
    for (const headerValue of ["safe\r\nInjected: yes", "unsupported-\u{1f600}"]) {
      await expect(
        runLiveValidation(input({ headers: { "X-Test": headerValue } }), {
          targetPolicy: publicTargetPolicy,
          transport: transport(),
        }),
      ).rejects.toMatchObject({ code: "INVALID_REQUEST_CONFIGURATION" });
    }
  });

  it("validates request bodies and serializes JSON without mutating the specification", async () => {
    const spec = {
      ...document(),
      paths: {
        "/items": {
          post: {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["name"],
                    properties: { name: { type: "string" } },
                  },
                },
              },
            },
            responses: { "200": { description: "Created" } },
          },
        },
      },
    };
    const before = structuredClone(spec);
    let captured: LiveTransportRequest | undefined;
    const report = await runLiveValidation(
      {
        specification: spec,
        baseUrl: "https://api.example.test",
        method: "POST",
        path: "/items",
        body: { name: "thing" },
      },
      {
        targetPolicy: publicTargetPolicy,
        transport: transport(
          { statusCode: 200, headers: {}, body: Buffer.alloc(0) },
          (request) => { captured = request; },
        ),
      },
    );

    expect(
      Object.entries(captured?.headers ?? {}).find(([name]) => name.toLowerCase() === "content-type")?.[1],
    ).toBe("application/json");
    expect(captured?.body?.toString("utf8")).toBe('{"name":"thing"}');
    expect(spec).toEqual(before);
    expect(report.overallStatus).toBe("PASS");
  });

  it("rejects missing required request bodies", async () => {
    const spec = {
      ...document(),
      paths: {
        "/items": {
          post: {
            requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
            responses: { "200": { description: "Created" } },
          },
        },
      },
    };
    await expect(
      runLiveValidation(
        { specification: spec, baseUrl: "https://api.example.test", method: "POST", path: "/items" },
        { targetPolicy: publicTargetPolicy, transport: transport() },
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST_CONFIGURATION" });
  });

  it("bounds serialized request body size", async () => {
    const spec = {
      openapi: "3.1.0",
      info: { title: "Text API", version: "1.0.0" },
      paths: {
        "/upload": {
          post: {
            requestBody: {
              required: true,
              content: { "text/plain": { schema: { type: "string" } } },
            },
            responses: { "204": { description: "Uploaded" } },
          },
        },
      },
    };
    await expect(
      runLiveValidation(
        {
          specification: spec,
          baseUrl: "https://api.example.test",
          method: "POST",
          path: "/upload",
          body: "x".repeat(1_048_577),
        },
        { targetPolicy: publicTargetPolicy, transport: transport() },
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST_CONFIGURATION" });
  });

  it("reports response schema, header, status, and media type failures deterministically", async () => {
    const invalid = response(
      {
        id: 7,
        state: "unknown",
        details: { owner: "A" },
        tags: [1],
        unexpected: true,
      },
      { headers: { "x-request-count": "not-an-integer" } },
    );
    const report = await runLiveValidation(input(), {
      targetPolicy: publicTargetPolicy,
      transport: transport(invalid),
      now: () => new Date("2025-01-01T00:00:00.000Z"),
      monotonicNow: (() => {
        let value = 0;
        return () => value++;
      })(),
    });

    expect(report.overallStatus).toBe("FAIL");
    expect(report.checks.some((check) => check.path?.includes("owner") && check.status === "FAIL")).toBe(true);
    expect(report.checks.some((check) => check.path === '$["tags"][0]' && check.status === "FAIL")).toBe(true);
    expect(report.checks.some((check) => check.category === "RESPONSE_HEADER" && check.status === "FAIL")).toBe(true);
    expect(report.checks.some((check) => check.path === '$["unexpected"]' && check.status === "FAIL")).toBe(true);
    expect(report.summary.failed).toBeGreaterThan(0);
  });

  it("reports missing required response headers and rejects incorrect content types", async () => {
    const body = response({ id: "1", state: "active", details: { owner: "Sam" }, tags: [] });
    const noHeader = { ...body, headers: { "content-type": "application/json" } };
    const missingHeader = await runLiveValidation(input(), {
      targetPolicy: publicTargetPolicy,
      transport: transport(noHeader),
    });
    expect(missingHeader.checks.some((check) => check.category === "RESPONSE_HEADER" && check.status === "FAIL")).toBe(true);

    const wrongType = await runLiveValidation(input(), {
      targetPolicy: publicTargetPolicy,
      transport: transport(
        response({ id: "1", state: "active", details: { owner: "Sam" }, tags: [] }, {
          contentType: "text/plain",
        }),
      ),
    });
    expect(wrongType.checks.some((check) => check.category === "CONTENT_TYPE" && check.status === "FAIL")).toBe(true);
  });

  it("does not guess a response schema when a missing Content-Type leaves multiple media types possible", async () => {
    const spec = {
      openapi: "3.1.0",
      info: { title: "Multi-media API", version: "1.0.0" },
      paths: {
        "/multi": {
          get: {
            responses: {
              "200": {
                description: "Multiple media types",
                content: {
                  "application/json": { schema: { type: "integer" } },
                  "text/plain": { schema: { type: "string" } },
                },
              },
            },
          },
        },
      },
    };
    const report = await runLiveValidation(
      { specification: spec, baseUrl: "https://api.example.test", method: "GET", path: "/multi" },
      {
        targetPolicy: publicTargetPolicy,
        transport: transport({ statusCode: 200, headers: {}, body: Buffer.from("12") }),
      },
    );
    expect(report.checks.some((check) => check.category === "CONTENT_TYPE" && check.status === "FAIL")).toBe(true);
    expect(report.checks.some((check) => check.category === "RESPONSE_SCHEMA" && check.status === "FAIL")).toBe(false);
    expect(report.checks.some((check) => check.category === "RESPONSE_BODY" && check.status === "WARNING")).toBe(true);
  });

  it("matches default responses and treats undeclared statuses as contract failures", async () => {
    const defaultResponse = await runLiveValidation(input(), {
      targetPolicy: publicTargetPolicy,
      transport: transport(response({ message: "not found" }, { statusCode: 404 })),
    });
    expect(defaultResponse.expectedStatusCode).toBe("default");
    expect(defaultResponse.checks.find((check) => check.category === "STATUS")?.status).toBe("PASS");

    const baseSpecification = document();
    const { default: removedDefaultResponse, ...declaredResponses } =
      baseSpecification.paths["/items/{id}"].get.responses;
    void removedDefaultResponse;
    const specification = {
      ...baseSpecification,
      paths: {
        ...baseSpecification.paths,
        "/items/{id}": {
          ...baseSpecification.paths["/items/{id}"],
          get: {
            ...baseSpecification.paths["/items/{id}"].get,
            responses: declaredResponses,
          },
        },
      },
    };
    const unmatched = await runLiveValidation(input({ specification }), {
      targetPolicy: publicTargetPolicy,
      transport: transport(response({}, { statusCode: 202 })),
    });
    expect(unmatched.checks.find((check) => check.category === "STATUS")?.status).toBe("FAIL");
  });

  it("handles HEAD and 204 responses without parsing an empty body as JSON", async () => {
    const headSpec = {
      openapi: "3.1.0",
      info: { title: "Head API", version: "1.0.0" },
      paths: { "/empty": { head: { responses: { "200": { description: "No content" } } } } },
    };
    const head = await runLiveValidation(
      { specification: headSpec, baseUrl: "https://api.example.test", method: "HEAD", path: "/empty" },
      {
      targetPolicy: publicTargetPolicy,
      transport: transport({ statusCode: 200, headers: {}, body: Buffer.alloc(0) }),
      },
    );
    expect(head.checks.some((check) => check.category === "RESPONSE_BODY" && check.status === "PASS")).toBe(true);

    const spec = {
      ...document(),
      paths: { "/empty": { get: { responses: { "204": { description: "No content" } } } } },
    };
    const noContent = await runLiveValidation(
      { specification: spec, baseUrl: "https://api.example.test", method: "GET", path: "/empty" },
      {
        targetPolicy: publicTargetPolicy,
        transport: transport({ statusCode: 204, headers: {}, body: Buffer.alloc(0) }),
      },
    );
    expect(noContent.overallStatus).toBe("PASS");
  });

  it("reports invalid JSON and rejects unsupported response encodings", async () => {
    const invalidJson = await runLiveValidation(input(), {
      targetPolicy: publicTargetPolicy,
      transport: transport({
        statusCode: 200,
        headers: { "content-type": "application/json" },
        body: Buffer.from("{not-json"),
      }),
    });
    expect(invalidJson.checks.some((check) => check.id.includes("body-decoding") && check.status === "FAIL")).toBe(true);
    expect(invalidJson.diagnostics.some((diagnostic) => diagnostic.code === "INVALID_RESPONSE_PAYLOAD")).toBe(true);

    for (const contentEncoding of ["gzip", ["gzip", "identity"]]) {
      await expect(
        runLiveValidation(input(), {
          targetPolicy: publicTargetPolicy,
          transport: transport({
            statusCode: 200,
            headers: {
              "content-type": "application/json",
              "content-encoding": contentEncoding,
            },
            body: Buffer.from("compressed-data"),
          }),
        }),
      ).rejects.toMatchObject({ code: "UNSUPPORTED_CONTENT_ENCODING" });
    }
  });

  it("supports local JSON Pointer response schemas and reports unsupported schema constructs", async () => {
    const spec = {
      ...document(),
      paths: {
        "/ref": {
          get: {
            responses: {
              "200": {
                description: "Referenced",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Item" },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Item: {
            type: "object",
            required: ["id"],
            properties: { id: { type: "integer" } },
          },
        },
      },
    };
    const report = await runLiveValidation(
      { specification: spec, baseUrl: "https://api.example.test", method: "GET", path: "/ref" },
      {
        targetPolicy: publicTargetPolicy,
        transport: transport(response({ id: 1 })),
      },
    );
    expect(report.overallStatus).toBe("PASS");

    const unsupportedSpec = {
      openapi: "3.1.0",
      info: { title: "Formatted API", version: "1.0.0" },
      paths: {
        "/email": {
          get: {
            responses: {
              "200": {
                description: "Email",
                content: {
                  "application/json": {
                    schema: { type: "string", format: "email" },
                  },
                },
              },
            },
          },
        },
      },
    };
    const unsupportedReport = await runLiveValidation(
      { specification: unsupportedSpec, baseUrl: "https://api.example.test", method: "GET", path: "/email" },
      { targetPolicy: publicTargetPolicy, transport: transport(response("not-an-email")) },
    );
    expect(unsupportedReport.diagnostics.some((diagnostic) =>
      diagnostic.code === "UNSUPPORTED_SCHEMA_CONSTRUCT",
    )).toBe(true);
    expect(unsupportedReport.overallStatus).toBe("WARNING");
  });

  it("resolves a valid local Path Item reference", async () => {
    const spec = {
      openapi: "3.1.0",
      info: { title: "Path Reference API", version: "1.0.0" },
      paths: {
        "/source": { get: { responses: { "200": { description: "OK" } } } },
        "/alias": { $ref: "#/paths/~1source" },
      },
    };
    const report = await runLiveValidation(
      { specification: spec, baseUrl: "https://api.example.test", method: "GET", path: "/alias" },
      {
        targetPolicy: publicTargetPolicy,
        transport: transport({ statusCode: 200, headers: {}, body: Buffer.alloc(0) }),
      },
    );
    expect(report.overallStatus).toBe("PASS");
    expect(report.operation.path).toBe("/alias");
  });

  it("stops recursive response schemas at a bounded depth", async () => {
    const spec = {
      openapi: "3.1.0",
      info: { title: "Recursive API", version: "1.0.0" },
      paths: {
        "/tree": {
          get: {
            responses: {
              "200": {
                description: "Tree",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Node" },
                  },
                },
              },
            },
          },
        },
      },
      components: {
        schemas: {
          Node: {
            type: "object",
            properties: { child: { $ref: "#/components/schemas/Node" } },
          },
        },
      },
    };
    let value: Record<string, unknown> = {};
    for (let depth = 0; depth < 70; depth++) value = { child: value };
    const report = await runLiveValidation(
      { specification: spec, baseUrl: "https://api.example.test", method: "GET", path: "/tree" },
      { targetPolicy: publicTargetPolicy, transport: transport(response(value)) },
    );
    expect(report.diagnostics.some((diagnostic) => diagnostic.code === "SCHEMA_DEPTH_LIMIT")).toBe(true);
    expect(report.overallStatus).toBe("WARNING");
  });

  it("evaluates oneOf branches independently without suppressing repeated branch violations", async () => {
    const spec = {
      openapi: "3.1.0",
      info: { title: "Composition API", version: "1.0.0" },
      paths: {
        "/value": {
          get: {
            responses: {
              "200": {
                description: "Value",
                content: {
                  "application/json": {
                    schema: { oneOf: [{ type: "string" }, { type: "boolean" }] },
                  },
                },
              },
            },
          },
        },
      },
    };
    const report = await runLiveValidation(
      { specification: spec, baseUrl: "https://api.example.test", method: "GET", path: "/value" },
      { targetPolicy: publicTargetPolicy, transport: transport(response(17)) },
    );
    expect(report.checks.some((check) => check.id.includes("ONEOF_VIOLATION") && check.status === "FAIL")).toBe(true);
    expect(report.overallStatus).toBe("FAIL");
  });

  it("does not leak authentication credentials into reports", async () => {
    const secret = "bearer-secret-value";
    const spec = {
      ...document(),
      components: {
        securitySchemes: { access: { type: "http", scheme: "bearer" } },
      },
      security: [{ access: [] }],
    };
    const report = await runLiveValidation(input({ specification: spec, credentials: { access: secret } }), {
      targetPolicy: publicTargetPolicy,
      transport: transport(),
    });
    expect(JSON.stringify(report)).not.toContain(secret);

    await expect(
      runLiveValidation(
        input({ specification: spec, credentials: { access: "token with spaces" } }),
        { targetPolicy: publicTargetPolicy, transport: transport() },
      ),
    ).rejects.toMatchObject({ code: "INVALID_REQUEST_CONFIGURATION" });
  });

  it("supports OpenAPI Basic and API-key authentication without exposing secrets", async () => {
    const basicSpec = {
      ...document(),
      components: {
        securitySchemes: { basic: { type: "http", scheme: "basic" } },
      },
      security: [{ basic: [] }],
    };
    let basicRequest: LiveTransportRequest | undefined;
    await runLiveValidation(
      input({
        specification: basicSpec,
        credentials: { basic: { username: "api-user", password: "private-password" } },
      }),
      {
        targetPolicy: publicTargetPolicy,
        transport: transport(undefined, (request) => { basicRequest = request; }),
      },
    );
    expect(
      Object.entries(basicRequest?.headers ?? {}).find(([name]) => name.toLowerCase() === "authorization")?.[1],
    ).toBe("Basic YXBpLXVzZXI6cHJpdmF0ZS1wYXNzd29yZA==");

    const apiKeySpec = {
      ...document(),
      components: {
        securitySchemes: { clientKey: { type: "apiKey", in: "query", name: "client-key" } },
      },
      security: [{ clientKey: [] }],
    };
    let apiKeyRequest: LiveTransportRequest | undefined;
    const secret = "private-api-key";
    const report = await runLiveValidation(
      input({ specification: apiKeySpec, credentials: { clientKey: secret } }),
      {
        targetPolicy: publicTargetPolicy,
        transport: transport(undefined, (request) => { apiKeyRequest = request; }),
      },
    );
    expect(apiKeyRequest?.pathAndQuery).toContain("client-key=private-api-key");
    expect(JSON.stringify(report)).not.toContain(secret);
  });

  it("converts malformed transport results into sanitized execution errors", async () => {
    await expect(
      runLiveValidation(input(), {
        targetPolicy: publicTargetPolicy,
        transport: async () => ({ statusCode: 200, headers: null, body: Buffer.alloc(0) }) as unknown as LiveTransportResponse,
      }),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("rejects responses that exceed the configured size even when an injected transport is used", async () => {
    await expect(
      runLiveValidation(input(), {
        targetPolicy: publicTargetPolicy,
        maxResponseBytes: 1_024,
        transport: transport({
          statusCode: 200,
          headers: { "content-type": "application/json" },
          body: Buffer.alloc(1_025),
        }),
      }),
    ).rejects.toMatchObject({ code: "RESPONSE_TOO_LARGE" });
  });

  it("preserves stable report output for repeated executions with fixed clocks", async () => {
    const makeReport = () =>
      runLiveValidation(input(), {
        targetPolicy: publicTargetPolicy,
        transport: transport(),
        now: () => new Date("2025-01-01T00:00:00.000Z"),
        monotonicNow: () => 10,
      });
    await expect(makeReport()).resolves.toEqual(await makeReport());
  });
});

describe("live validation API", () => {
  const trustedAllowSecurity: LiveValidationSecurityMiddleware = {
    authenticate: (_request, _response, next) => next(),
    authorize: (_request, _response, next) => next(),
  };

  it("returns a successful structured report through the mounted route", async () => {
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter({
      targetPolicy: publicTargetPolicy,
      transport: transport(),
      now: () => new Date("2025-01-01T00:00:00.000Z"),
      monotonicNow: () => 10,
    }, trustedAllowSecurity));

    const result = await request(testApp)
      .post("/api/live-validation/run")
      .send(input());
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      success: true,
      report: { overallStatus: "PASS", executionStatus: "COMPLETED" },
    });
  });

  it("fails closed without trusted authentication and authorization, even for allowlisted private targets", async () => {
    let transportInvoked = false;
    const privateOrigin = "https://api.example.test";
    const securedNetworkPolicy = {
      allowedOrigins: new Set([privateOrigin]),
      allowedPrivateAddresses: new Set(["10.2.3.4"]),
      resolveHost: async () => [{ address: "10.2.3.4", family: 4 as const }],
    };
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter({
      targetPolicy: securedNetworkPolicy,
      transport: async () => {
        transportInvoked = true;
        return response({});
      },
    }));

    const result = await request(testApp)
      .post("/api/live-validation/run")
      .send(input());
    expect(result.status).toBe(503);
    expect(result.body).toMatchObject({
      success: false,
      error: { code: "LIVE_VALIDATION_SECURITY_NOT_CONFIGURED" },
    });
    expect(transportInvoked).toBe(false);
  });

  it("runs authentication then authorization before the engine on every HTTP method", async () => {
    let authenticationCalls = 0;
    let authorizationCalls = 0;
    let transportInvoked = false;
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter({
      targetPolicy: publicTargetPolicy,
      transport: async () => {
        transportInvoked = true;
        return response({});
      },
    }, {
      authenticate: (_request, response) => {
        authenticationCalls++;
        response.status(401).json({
          success: false,
          error: { code: "UNAUTHENTICATED", message: "Authentication required." },
        });
      },
      authorize: (_request, _response, next) => {
        authorizationCalls++;
        next();
      },
    }));

    const postResult = await request(testApp)
      .post("/api/live-validation/run")
      .send(input());
    const getResult = await request(testApp).get("/api/live-validation/run");

    expect(postResult.status).toBe(401);
    expect(getResult.status).toBe(401);
    expect(authenticationCalls).toBe(2);
    expect(authorizationCalls).toBe(0);
    expect(transportInvoked).toBe(false);
  });

  it("authenticates and authorizes CORS preflight requests before responding", async () => {
    let authenticationCalls = 0;
    let authorizationCalls = 0;
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter({}, {
      authenticate: (_request, _response, next) => {
        authenticationCalls++;
        next();
      },
      authorize: (_request, _response, next) => {
        authorizationCalls++;
        next();
      },
    }));

    const result = await request(testApp)
      .options("/api/live-validation/run")
      .set("Origin", "https://client.example.test")
      .set("Access-Control-Request-Method", "POST");
    expect(result.status).toBe(204);
    expect(authenticationCalls).toBe(1);
    expect(authorizationCalls).toBe(1);
  });

  it("blocks authenticated but unauthorized callers before transport execution", async () => {
    let transportInvoked = false;
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter({
      targetPolicy: publicTargetPolicy,
      transport: async () => {
        transportInvoked = true;
        return response({});
      },
    }, {
      authenticate: (_request, _response, next) => next(),
      authorize: (_request, response) => {
        response.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Live validation access denied." },
        });
      },
    }));

    const result = await request(testApp)
      .post("/api/live-validation/run")
      .send(input());
    expect(result.status).toBe(403);
    expect(result.body.error.code).toBe("FORBIDDEN");
    expect(transportInvoked).toBe(false);
  });

  it("fails closed when the security middleware configuration is incomplete at runtime", async () => {
    let transportInvoked = false;
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter(
      {
        targetPolicy: publicTargetPolicy,
        transport: async () => {
          transportInvoked = true;
          return response({});
        },
      },
      { authenticate: (_request, _response, next) => next() } as LiveValidationSecurityMiddleware,
    ));

    const result = await request(testApp).get("/api/live-validation/run");
    expect(result.status).toBe(503);
    expect(result.body.error.code).toBe("LIVE_VALIDATION_SECURITY_NOT_CONFIGURED");
    expect(transportInvoked).toBe(false);
  });

  it("fails closed when trusted authentication middleware rejects or is unavailable", async () => {
    let authorizationCalls = 0;
    let transportInvoked = false;
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter({
      targetPolicy: publicTargetPolicy,
      transport: async () => {
        transportInvoked = true;
        return response({});
      },
    }, {
      authenticate: async () => {
        throw new Error("sensitive identity-provider detail");
      },
      authorize: (_request, _response, next) => {
        authorizationCalls++;
        next();
      },
    }));
    testApp.use(requestErrorHandler);

    const result = await request(testApp)
      .post("/api/live-validation/run")
      .send(input());
    expect(result.status).toBe(500);
    expect(result.body).toMatchObject({
      success: false,
      error: { code: "INTERNAL_SERVER_ERROR" },
    });
    expect(JSON.stringify(result.body)).not.toContain("sensitive identity-provider detail");
    expect(authorizationCalls).toBe(0);
    expect(transportInvoked).toBe(false);
  });

  it("preserves target-policy enforcement when trusted access controls are enabled", async () => {
    let transportInvoked = false;
    const privateTargetPolicy = {
      allowedOrigins: new Set(["https://api.example.test"]),
      resolveHost: async () => [{ address: "127.0.0.1", family: 4 as const }],
    };
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter({
      targetPolicy: privateTargetPolicy,
      transport: async () => {
        transportInvoked = true;
        return response({});
      },
    }, trustedAllowSecurity));

    const result = await request(testApp)
      .post("/api/live-validation/run")
      .send(input());
    expect(result.status).toBe(403);
    expect(result.body.error.code).toBe("TARGET_REJECTED");
    expect(transportInvoked).toBe(false);
  });

  it("returns structured request validation errors", async () => {
    const testApp = express();
    testApp.use("/api/live-validation", createLiveValidationRouter(
      {},
      trustedAllowSecurity,
    ));
    const result = await request(testApp)
      .post("/api/live-validation/run")
      .send({ method: "TRACE" });
    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({
      success: false,
      error: { code: "INVALID_INPUT" },
    });
    expect(JSON.stringify(result.body)).not.toContain("stack");
  });

  it("preserves the health endpoint", async () => {
    const result = await request(app).get("/api/health");
    expect(result.status).toBe(503);
    expect(result.body.database.status).toBe("disconnected");
  });
});
