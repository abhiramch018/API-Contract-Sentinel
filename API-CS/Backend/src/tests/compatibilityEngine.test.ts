import { describe, expect, it } from "vitest";
import { compareApiContracts } from "../services/compatibility/compatibilityEngine";
import type { OpenApiDocument } from "../services/compatibility/types";

type JsonSchema = Record<string, unknown>;

function operationWithResponse(schema: JsonSchema, statusCode = "200") {
  return {
    responses: {
      [statusCode]: {
        description: "Response",
        content: {
          "application/json": { schema },
        },
      },
    },
  };
}

function contract(
  pathItems: Record<string, Record<string, unknown>>,
  components?: Record<string, unknown>,
): OpenApiDocument {
  return {
    openapi: "3.1.0",
    info: { title: "Test API", version: "1.0.0" },
    paths: pathItems,
    ...(components ? { components } : {}),
  };
}

function reportForSchemas(oldSchema: JsonSchema, newSchema: JsonSchema) {
  return compareApiContracts(
    contract({ "/items": { get: operationWithResponse(oldSchema) } }),
    contract({ "/items": { get: operationWithResponse(newSchema) } }),
  );
}

function findingCodes(report: ReturnType<typeof compareApiContracts>): string[] {
  return report.findings.map((finding) => finding.code);
}

describe("compareApiContracts", () => {
  it("reports no changes for identical contracts", () => {
    const document = contract({
      "/items": {
        get: operationWithResponse({
          type: "object",
          properties: { id: { type: "integer" } },
        }),
      },
    });

    expect(compareApiContracts(document, document)).toMatchObject({
      summary: { totalFindings: 0, breakingChanges: 0, nonBreakingChanges: 0 },
      findings: [],
      diagnostics: [],
    });
  });

  it("reports a removed API path", () => {
    const report = compareApiContracts(
      contract({ "/gone": { get: operationWithResponse({ type: "string" }) } }),
      contract({}),
    );

    expect(report.findings).toMatchObject([
      { code: "PATH_REMOVED", path: "/gone", oldValue: "/gone", newValue: null },
    ]);
  });

  it("reports a removed HTTP method without treating path metadata as an operation", () => {
    const report = compareApiContracts(
      contract({
        "/items": {
          get: operationWithResponse({ type: "string" }),
          post: operationWithResponse({ type: "string" }),
          summary: "Metadata is not an HTTP method",
        },
      }),
      contract({
        "/items": {
          post: operationWithResponse({ type: "string" }),
          summary: "Metadata is not an HTTP method",
        },
      }),
    );

    expect(report.findings).toMatchObject([
      { code: "OPERATION_REMOVED", path: "/items", method: "get" },
    ]);
  });

  it("matches parameters by name and location when an optional parameter becomes required", () => {
    const oldOperation = {
      parameters: [
        { name: "q", in: "query", required: false, schema: { type: "string" } },
        { name: "x-token", in: "header", required: false, schema: { type: "string" } },
      ],
      ...operationWithResponse({ type: "string" }),
    };
    const newOperation = {
      parameters: [
        { name: "x-token", in: "header", required: false, schema: { type: "string" } },
        { name: "q", in: "query", required: true, schema: { type: "string" } },
      ],
      ...operationWithResponse({ type: "string" }),
    };
    const report = compareApiContracts(
      contract({ "/items": { get: oldOperation } }),
      contract({ "/items": { get: newOperation } }),
    );

    expect(report.findings).toMatchObject([
      {
        code: "REQUEST_PARAMETER_REQUIRED",
        parameterName: "q",
        parameterIn: "query",
      },
    ]);
  });

  it("reports a newly introduced required parameter", () => {
    const report = compareApiContracts(
      contract({ "/items": { get: operationWithResponse({ type: "string" }) } }),
      contract({
        "/items": {
          get: {
            parameters: [{ name: "tenant", in: "header", required: true, schema: { type: "string" } }],
            ...operationWithResponse({ type: "string" }),
          },
        },
      }),
    );

    expect(report.findings).toMatchObject([
      { code: "REQUIRED_PARAMETER_ADDED", parameterName: "tenant", parameterIn: "header" },
    ]);
  });

  it("does not report a newly introduced optional parameter as breaking", () => {
    const report = compareApiContracts(
      contract({ "/items": { get: operationWithResponse({ type: "string" }) } }),
      contract({
        "/items": {
          get: {
            parameters: [{ name: "page", in: "query", required: false, schema: { type: "integer" } }],
            ...operationWithResponse({ type: "string" }),
          },
        },
      }),
    );

    expect(report.findings).toEqual([]);
  });

  it("reports a request body becoming required", () => {
    const oldOperation = {
      requestBody: {
        required: false,
        content: { "application/json": { schema: { type: "object" } } },
      },
      ...operationWithResponse({ type: "string" }),
    };
    const newOperation = {
      requestBody: {
        required: true,
        content: { "application/json": { schema: { type: "object" } } },
      },
      ...operationWithResponse({ type: "string" }),
    };
    const report = compareApiContracts(
      contract({ "/items": { post: oldOperation } }),
      contract({ "/items": { post: newOperation } }),
    );

    expect(report.findings).toMatchObject([
      { code: "REQUEST_BODY_REQUIRED", method: "post", oldValue: false, newValue: true },
    ]);
  });

  it("reports a newly added required request property", () => {
    const oldSchema = {
      type: "object",
      properties: { name: { type: "string" } },
    };
    const newSchema = {
      type: "object",
      properties: { name: { type: "string" }, tenant: { type: "string" } },
      required: ["tenant"],
    };
    const report = compareApiContracts(
      contract({
        "/items": {
          post: {
            requestBody: { content: { "application/json": { schema: oldSchema } } },
            ...operationWithResponse({ type: "string" }),
          },
        },
      }),
      contract({
        "/items": {
          post: {
            requestBody: { content: { "application/json": { schema: newSchema } } },
            ...operationWithResponse({ type: "string" }),
          },
        },
      }),
    );

    expect(report.findings).toMatchObject([
      {
        code: "REQUIRED_REQUEST_PROPERTY_ADDED",
        propertyPath: "tenant",
        oldValue: null,
        newValue: true,
      },
    ]);
  });

  it("reports an existing optional request property becoming required", () => {
    const report = compareApiContracts(
      contract({
        "/items": {
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: { type: "object", properties: { name: { type: "string" } } },
                },
              },
            },
            ...operationWithResponse({ type: "string" }),
          },
        },
      }),
      contract({
        "/items": {
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: { name: { type: "string" } },
                    required: ["name"],
                  },
                },
              },
            },
            ...operationWithResponse({ type: "string" }),
          },
        },
      }),
    );

    expect(report.findings).toMatchObject([
      { code: "REQUIRED_REQUEST_PROPERTY_ADDED", propertyPath: "name", oldValue: false },
    ]);
  });

  it("reports a removed top-level response property", () => {
    const report = reportForSchemas(
      { type: "object", properties: { id: { type: "integer" }, email: { type: "string" } } },
      { type: "object", properties: { id: { type: "integer" } } },
    );

    expect(report.findings).toMatchObject([
      {
        code: "RESPONSE_PROPERTY_REMOVED",
        path: "/items",
        method: "get",
        responseStatusCode: "200",
        propertyPath: "email",
        oldValue: "string",
        newValue: null,
      },
    ]);
  });

  it("reports a removed nested response property", () => {
    const report = reportForSchemas(
      {
        type: "object",
        properties: {
          profile: {
            type: "object",
            properties: { address: { type: "object", properties: { city: { type: "string" } } } },
          },
        },
      },
      {
        type: "object",
        properties: {
          profile: {
            type: "object",
            properties: { address: { type: "object", properties: {} } },
          },
        },
      },
    );

    expect(report.findings).toMatchObject([
      { code: "RESPONSE_PROPERTY_REMOVED", propertyPath: "profile.address.city" },
    ]);
  });

  it("reports incompatible primitive response property types", () => {
    const report = reportForSchemas(
      { type: "object", properties: { count: { type: "string" } } },
      { type: "object", properties: { count: { type: "integer" } } },
    );

    expect(report.findings).toMatchObject([
      {
        code: "RESPONSE_PROPERTY_TYPE_CHANGED",
        propertyPath: "count",
        oldValue: "string",
        newValue: "integer",
      },
    ]);
  });

  it("reports an object response property changing to a primitive", () => {
    const report = reportForSchemas(
      {
        type: "object",
        properties: { profile: { type: "object", properties: { name: { type: "string" } } } },
      },
      { type: "object", properties: { profile: { type: "boolean" } } },
    );

    expect(report.findings).toMatchObject([
      {
        code: "RESPONSE_PROPERTY_TYPE_CHANGED",
        propertyPath: "profile",
        oldValue: "object",
        newValue: "boolean",
      },
    ]);
    expect(report.findings).toHaveLength(1);
  });

  it("reports an incompatible array item type change", () => {
    const report = reportForSchemas(
      { type: "object", properties: { tags: { type: "array", items: { type: "string" } } } },
      { type: "object", properties: { tags: { type: "array", items: { type: "integer" } } } },
    );

    expect(report.findings).toMatchObject([
      { code: "RESPONSE_PROPERTY_TYPE_CHANGED", propertyPath: "tags[]", oldValue: "string", newValue: "integer" },
    ]);
  });

  it("reports multiple breaking changes in one comparison", () => {
    const report = compareApiContracts(
      contract({
        "/removed": { get: operationWithResponse({ type: "string" }) },
        "/items": {
          get: {
            parameters: [{ name: "q", in: "query", required: false }],
            ...operationWithResponse({ type: "object", properties: { old: { type: "string" } } }),
          },
          post: operationWithResponse({ type: "string" }),
        },
      }),
      contract({
        "/items": {
          get: {
            parameters: [{ name: "q", in: "query", required: true }],
            ...operationWithResponse({ type: "object", properties: {} }),
          },
        },
      }),
    );

    expect(findingCodes(report)).toEqual([
      "REQUEST_PARAMETER_REQUIRED",
      "RESPONSE_PROPERTY_REMOVED",
      "OPERATION_REMOVED",
      "PATH_REMOVED",
    ]);
    expect(report.summary).toEqual({
      totalFindings: 4,
      breakingChanges: 4,
      nonBreakingChanges: 0,
    });
  });

  it("compares response statuses exactly and reports a removed status", () => {
    const oldOperation = {
      responses: {
        "200": { description: "OK", content: { "application/json": { schema: { type: "string" } } } },
        "404": { description: "Missing" },
      },
    };
    const newOperation = {
      responses: {
        "200": { description: "OK", content: { "application/json": { schema: { type: "string" } } } },
        "201": { description: "Created" },
      },
    };
    const report = compareApiContracts(
      contract({ "/items": { get: oldOperation } }),
      contract({ "/items": { get: newOperation } }),
    );

    expect(report.findings).toMatchObject([
      { code: "RESPONSE_REMOVED", responseStatusCode: "404" },
    ]);
  });

  it("compares multiple HTTP methods independently on a path", () => {
    const report = compareApiContracts(
      contract({
        "/items": {
          get: operationWithResponse({ type: "string" }),
          post: operationWithResponse({ type: "string" }),
        },
      }),
      contract({ "/items": { post: operationWithResponse({ type: "string" }) } }),
    );

    expect(report.findings).toMatchObject([
      { code: "OPERATION_REMOVED", method: "get" },
    ]);
  });

  it("resolves local schema references", () => {
    const oldDocument = contract(
      { "/users": { get: operationWithResponse({ $ref: "#/components/schemas/User" }) } },
      {
        schemas: {
          User: { type: "object", properties: { email: { type: "string" } } },
        },
      },
    );
    const newDocument = contract(
      { "/users": { get: operationWithResponse({ $ref: "#/components/schemas/User" }) } },
      {
        schemas: {
          User: { type: "object", properties: { email: { type: "integer" } } },
        },
      },
    );
    const report = compareApiContracts(oldDocument, newDocument);

    expect(report.findings).toMatchObject([
      { code: "RESPONSE_PROPERTY_TYPE_CHANGED", propertyPath: "email" },
    ]);
    expect(report.diagnostics).toEqual([]);
  });

  it("reports the resolved type when a referenced response property is removed", () => {
    const oldDocument = contract(
      {
        "/users": {
          get: operationWithResponse({
            type: "object",
            properties: { id: { $ref: "#/components/schemas/Identifier" } },
          }),
        },
      },
      { schemas: { Identifier: { type: "integer" } } },
    );
    const newDocument = contract(
      {
        "/users": {
          get: operationWithResponse({ type: "object", properties: {} }),
        },
      },
    );

    expect(compareApiContracts(oldDocument, newDocument).findings).toMatchObject([
      { code: "RESPONSE_PROPERTY_REMOVED", propertyPath: "id", oldValue: "integer" },
    ]);
  });

  it("reports changes at every occurrence of a shared local schema reference", () => {
    const makeDocument = (type: string) =>
      contract(
        {
          "/users": {
            get: operationWithResponse({
              type: "object",
              properties: {
                billing: { $ref: "#/components/schemas/Address" },
                shipping: { $ref: "#/components/schemas/Address" },
              },
            }),
          },
        },
        {
          schemas: {
            Address: { type: "object", properties: { city: { type } } },
          },
        },
      );

    const report = compareApiContracts(makeDocument("string"), makeDocument("integer"));

    expect(report.findings.map((finding) => finding.propertyPath)).toEqual([
      "billing.city",
      "shipping.city",
    ]);
  });

  it("safely compares recursive schemas", () => {
    const makeRecursiveDocument = (nameType: string) =>
      contract(
        {
          "/nodes": {
            get: operationWithResponse({ $ref: "#/components/schemas/Node" }),
          },
        },
        {
          schemas: {
            Node: {
              type: "object",
              properties: {
                name: { type: nameType },
                next: { $ref: "#/components/schemas/Node" },
              },
            },
          },
        },
      );

    const report = compareApiContracts(makeRecursiveDocument("string"), makeRecursiveDocument("integer"));

    expect(report.findings).toMatchObject([
      { code: "RESPONSE_PROPERTY_TYPE_CHANGED", propertyPath: "name" },
    ]);
    expect(report.findings).toHaveLength(1);
  });

  it("stops deep schema comparison with a diagnostic instead of overflowing the stack", () => {
    const makeDeepSchema = (leafType: string): JsonSchema => {
      let schema: JsonSchema = { type: leafType };
      for (let index = 0; index < 12_000; index += 1) {
        schema = { type: "object", properties: { child: schema } };
      }
      return schema;
    };

    const report = reportForSchemas(makeDeepSchema("string"), makeDeepSchema("string"));

    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "UNANALYZED_RESPONSE_CHANGE",
        keyword: "maximumDepth",
      }),
    );
  });

  it("serializes deeply nested response headers without overflowing the stack", () => {
    const makeDeepHeader = (): JsonSchema => {
      let value: JsonSchema = { value: "same" };
      for (let index = 0; index < 12_000; index += 1) {
        value = { child: value };
      }
      return value;
    };
    const operationWithDeepHeader = () => ({
      responses: {
        "200": {
          description: "OK",
          headers: { "X-Deep": makeDeepHeader() },
        },
      },
    });

    const report = compareApiContracts(
      contract({ "/items": { get: operationWithDeepHeader() } }),
      contract({ "/items": { get: operationWithDeepHeader() } }),
    );

    expect(report.diagnostics).toEqual([]);
  });

  it("uses a default response as a conservative fallback for a removed status", () => {
    const oldOperation = {
      responses: {
        "404": {
          description: "Not found",
          content: { "application/json": { schema: { type: "string" } } },
        },
      },
    };
    const newOperation = {
      responses: {
        default: {
          description: "Any response",
          content: { "application/json": { schema: { type: "string" } } },
        },
      },
    };

    expect(
      compareApiContracts(
        contract({ "/items": { get: oldOperation } }),
        contract({ "/items": { get: newOperation } }),
      ).findings,
    ).toEqual([]);
  });

  it("reports broadening a concrete response media type to a wildcard", () => {
    const oldOperation = {
      responses: {
        "200": {
          description: "OK",
          content: { "application/json": { schema: { type: "string" } } },
        },
      },
    };
    const newOperation = {
      responses: {
        "200": {
          description: "OK",
          content: { "application/*": { schema: { type: "string" } } },
        },
      },
    };

    expect(
      compareApiContracts(
        contract({ "/items": { get: oldOperation } }),
        contract({ "/items": { get: newOperation } }),
      ).findings,
    ).toMatchObject([
      { code: "RESPONSE_MEDIA_TYPE_REMOVED", mediaType: "application/json" },
    ]);
  });

  it("accepts narrowing an old wildcard response media type to a concrete type", () => {
    const oldOperation = {
      responses: {
        "200": {
          description: "OK",
          content: { "application/*": { schema: { type: "string" } } },
        },
      },
    };
    const newOperation = {
      responses: {
        "200": {
          description: "OK",
          content: { "application/json": { schema: { type: "string" } } },
        },
      },
    };

    expect(
      compareApiContracts(
        contract({ "/items": { get: oldOperation } }),
        contract({ "/items": { get: newOperation } }),
      ).findings,
    ).toEqual([]);
  });

  it("checks every concrete replacement for a wildcard response media type", () => {
    const oldOperation = {
      responses: {
        "200": {
          description: "OK",
          content: { "application/*": { schema: { type: "string" } } },
        },
      },
    };
    const newOperation = {
      responses: {
        "200": {
          description: "OK",
          content: {
            "application/json": { schema: { type: "string" } },
            "application/xml": { schema: { type: "integer" } },
          },
        },
      },
    };

    expect(
      compareApiContracts(
        contract({ "/items": { get: oldOperation } }),
        contract({ "/items": { get: newOperation } }),
      ).findings,
    ).toMatchObject([
      {
        code: "RESPONSE_PROPERTY_TYPE_CHANGED",
        mediaType: "application/xml",
        oldValue: "string",
        newValue: "integer",
      },
    ]);
  });

  it("diagnoses when a wildcard request media type is narrowed to one concrete type", () => {
    const oldOperation = {
      requestBody: {
        content: { "application/*": { schema: { type: "object" } } },
      },
      ...operationWithResponse({ type: "string" }),
    };
    const newOperation = {
      requestBody: {
        content: { "application/json": { schema: { type: "object" } } },
      },
      ...operationWithResponse({ type: "string" }),
    };

    expect(
      compareApiContracts(
        contract({ "/items": { post: oldOperation } }),
        contract({ "/items": { post: newOperation } }),
      ).diagnostics,
    ).toContainEqual(
      expect.objectContaining({
        code: "UNANALYZED_REQUEST_CHANGE",
        mediaType: "application/*",
        message: expect.stringContaining("was removed"),
      }),
    );
  });

  it("accepts broadening the media types accepted for a request body", () => {
    const oldOperation = {
      requestBody: {
        content: { "application/json": { schema: { type: "object" } } },
      },
      ...operationWithResponse({ type: "string" }),
    };
    const newOperation = {
      requestBody: {
        content: { "application/*": { schema: { type: "object" } } },
      },
      ...operationWithResponse({ type: "string" }),
    };

    expect(
      compareApiContracts(
        contract({ "/items": { post: oldOperation } }),
        contract({ "/items": { post: newOperation } }),
      ).diagnostics,
    ).toEqual([]);
  });

  it("reports an incompatible change in nullable response types", () => {
    const report = reportForSchemas(
      { type: "object", properties: { name: { type: "string" } } },
      { type: "object", properties: { name: { type: "string", nullable: true } } },
    );

    expect(report.findings).toMatchObject([
      {
        code: "RESPONSE_PROPERTY_TYPE_CHANGED",
        propertyPath: "name",
        oldValue: "string",
        newValue: "null | string",
      },
    ]);
  });

  it("diagnoses path-item references without reporting false operation removals", () => {
    const report = compareApiContracts(
      contract({ "/items": { get: operationWithResponse({ type: "string" }) } }),
      contract({ "/items": { $ref: "#/components/pathItems/Items" } }),
    );

    expect(report.findings).toEqual([]);
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({ code: "UNSUPPORTED_PATH_ITEM_REFERENCE" }),
    );
  });

  it("reports unsupported schema constructs as diagnostics without inventing breaking findings", () => {
    const report = reportForSchemas(
      { type: "string", allOf: [{ type: "string" }] },
      { type: "string", allOf: [{ type: "integer" }] },
    );

    expect(report.findings).toEqual([]);
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "UNSUPPORTED_SCHEMA_CONSTRUCT",
        keyword: "allOf",
      }),
    );
  });

  it("sorts findings deterministically by path, method, rule, and property", () => {
    const report = compareApiContracts(
      contract({
        "/z": { get: operationWithResponse({ type: "string" }) },
        "/a": {
          post: operationWithResponse({ type: "string" }),
          get: operationWithResponse({ type: "string" }),
        },
      }),
      contract({ "/a": {}, "/z": {} }),
    );

    expect(report.findings.map((finding) => [finding.path, finding.method ?? "", finding.code])).toEqual([
      ["/a", "get", "OPERATION_REMOVED"],
      ["/a", "post", "OPERATION_REMOVED"],
      ["/z", "get", "OPERATION_REMOVED"],
    ]);
  });

  it("returns identical output for repeated comparisons", () => {
    const oldDocument = contract({
      "/items": { get: operationWithResponse({ type: "object", properties: { id: { type: "string" } } }) },
    });
    const newDocument = contract({
      "/items": { get: operationWithResponse({ type: "object", properties: { id: { type: "integer" } } }) },
    });

    expect(compareApiContracts(oldDocument, newDocument)).toEqual(
      compareApiContracts(oldDocument, newDocument),
    );
  });

  it("does not mutate either input document", () => {
    const oldDocument = contract({
      "/items": { get: operationWithResponse({ type: "object", properties: { id: { type: "string" } } }) },
    });
    const newDocument = contract({
      "/items": { get: operationWithResponse({ type: "object", properties: { id: { type: "integer" } } }) },
    });
    const oldSnapshot = JSON.stringify(oldDocument);
    const newSnapshot = JSON.stringify(newDocument);

    compareApiContracts(oldDocument, newDocument);

    expect(JSON.stringify(oldDocument)).toBe(oldSnapshot);
    expect(JSON.stringify(newDocument)).toBe(newSnapshot);
  });
});
