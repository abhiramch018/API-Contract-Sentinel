import request from "supertest";
import { describe, expect, it } from "vitest";
import app from "../app";
import { createApp } from "../app";
import {
  OpenApiValidationError,
} from "../types/openapi";
import { parseOpenApiSpecification } from "../services/openapi/openApiParser";

function validDocument() {
  return {
    openapi: "3.1.0",
    info: { title: "Test API", version: "1.0.0" },
    paths: {
      "/health": {
        get: {
          responses: {
            "200": { description: "OK" },
          },
        },
      },
      "/users": {
        get: {
          responses: {
            "200": { description: "Users returned" },
          },
        },
        post: {
          responses: {
            "201": { description: "User created" },
          },
        },
      },
    },
  };
}

const validYaml = `openapi: 3.1.0
info:
  title: Test API
  version: 1.0.0
paths:
  /health:
    get:
      responses:
        '200':
          description: OK
`;

describe("parseOpenApiSpecification", () => {
  it("parses and validates JSON text", async () => {
    const result = await parseOpenApiSpecification(JSON.stringify(validDocument()), "json");

    expect(result).toMatchObject({
      title: "Test API",
      version: "1.0.0",
      openapiVersion: "3.1.0",
      pathCount: 2,
      operationCount: 3,
    });
    expect(result.document).toEqual(validDocument());
  });

  it("parses and validates YAML text", async () => {
    const result = await parseOpenApiSpecification(validYaml, "yaml");

    expect(result).toMatchObject({ title: "Test API", pathCount: 1, operationCount: 1 });
  });

  it("accepts an already-parsed document object", async () => {
    const result = await parseOpenApiSpecification(validDocument());

    expect(result.document).toEqual(validDocument());
  });

  it("returns a structured error for invalid JSON", async () => {
    await expect(parseOpenApiSpecification('{"openapi":', "json")).rejects.toMatchObject({
      code: "INVALID_JSON",
    });
  });

  it("returns a structured error for invalid YAML", async () => {
    await expect(parseOpenApiSpecification("openapi: [", "yaml")).rejects.toMatchObject({
      code: "INVALID_YAML",
    });
  });

  it("rejects a missing OpenAPI version", async () => {
    const document = validDocument();
    delete (document as { openapi?: string }).openapi;

    await expect(parseOpenApiSpecification(document)).rejects.toMatchObject({
      code: "MISSING_OPENAPI_VERSION",
    });
  });

  it("rejects unsupported OpenAPI versions", async () => {
    const document = { ...validDocument(), openapi: "2.0.0" };

    await expect(parseOpenApiSpecification(document)).rejects.toMatchObject({
      code: "UNSUPPORTED_OPENAPI_VERSION",
    });
  });

  it("rejects missing required document structure", async () => {
    const document = { openapi: "3.1.0", info: { title: "Test API", version: "1.0.0" } };

    await expect(parseOpenApiSpecification(document)).rejects.toMatchObject({
      code: "MISSING_REQUIRED_FIELD",
    });
  });

  it("rejects invalid paths and operations", async () => {
    const invalidPath = {
      ...validDocument(),
      paths: { users: { get: { responses: {} } } },
    };
    const invalidOperation = {
      ...validDocument(),
      paths: { "/users": { get: "not-an-operation" } },
    };

    await expect(parseOpenApiSpecification(invalidPath)).rejects.toMatchObject({
      code: "INVALID_PATH",
    });
    await expect(parseOpenApiSpecification(invalidOperation)).rejects.toMatchObject({
      code: "INVALID_OPERATION",
    });
  });

  it("rejects missing internal references and external references", async () => {
    const missingInternalReference = {
      ...validDocument(),
      paths: {
        "/users": {
          get: {
            parameters: [{ $ref: "#/components/parameters/Missing" }],
            responses: { "200": { description: "OK" } },
          },
        },
      },
    };
    const externalReference = {
      ...validDocument(),
      paths: {
        "/users": {
          get: {
            responses: {
              "200": { $ref: "https://example.invalid/openapi.yml#/responses/OK" },
            },
          },
        },
      },
    };

    await expect(parseOpenApiSpecification(missingInternalReference)).rejects.toMatchObject({
      code: "INVALID_REFERENCE",
      details: [expect.objectContaining({ message: expect.stringContaining("$ref") })],
    });
    await expect(parseOpenApiSpecification(externalReference)).rejects.toMatchObject({
      code: "INVALID_REFERENCE",
    });
  });

  it("rejects empty input and malformed objects", async () => {
    await expect(parseOpenApiSpecification("  ", "json")).rejects.toMatchObject({
      code: "EMPTY_INPUT",
    });
    await expect(parseOpenApiSpecification(null)).rejects.toMatchObject({
      code: "INVALID_DOCUMENT",
    });
  });

  it("rejects non-JSON properties attached to arrays", async () => {
    const values: unknown[] = [];
    Object.defineProperty(values, "hidden", { value: "not JSON" });
    const document = { ...validDocument(), "x-extra": values };

    await expect(parseOpenApiSpecification(document)).rejects.toMatchObject({
      code: "INVALID_DOCUMENT",
    });
  });

  it("rejects documents that exceed the supported nesting depth without overflowing the stack", async () => {
    let schema: Record<string, unknown> = { type: "string" };
    for (let index = 0; index < 12_000; index += 1) {
      schema = { type: "object", properties: { child: schema } };
    }
    const document = {
      openapi: "3.1.0",
      info: { title: "Test API", version: "1.0.0" },
      paths: {
        "/deep": {
          get: {
            responses: {
              "200": {
                description: "OK",
                content: { "application/json": { schema } },
              },
            },
          },
        },
      },
    };

    await expect(parseOpenApiSpecification(document)).rejects.toMatchObject({
      code: "INVALID_DOCUMENT",
      message: "The OpenAPI document exceeds the maximum nesting depth.",
    });
  });

  it("exposes structured validation errors without parser details", async () => {
    try {
      await parseOpenApiSpecification({ openapi: "3.1.0", info: {}, paths: {} });
      throw new Error("Expected validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(OpenApiValidationError);
      expect((error as Error).message).toBe("The OpenAPI info object must include a title and version.");
      expect((error as Error).stack).toBeDefined();
    }
  });
});

describe("OpenAPI validation endpoint", () => {
  it("validates a JSON request and reports its summary", async () => {
    const response = await request(app).post("/api/openapi/validate").send(validDocument());

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      title: "Test API",
      version: "1.0.0",
      openapiVersion: "3.1.0",
      pathCount: 2,
      operationCount: 3,
    });
    expect(response.body.document).toEqual(validDocument());
  });

  it("validates a YAML file upload", async () => {
    const response = await request(app)
      .post("/api/openapi/validate")
      .attach("file", Buffer.from(validYaml), {
        filename: "openapi.yaml",
        contentType: "application/yaml",
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ success: true, openapiVersion: "3.1.0" });
  });

  it("returns a structured validation failure", async () => {
    const response = await request(app)
      .post("/api/openapi/validate")
      .send({ openapi: "3.1.0", info: {}, paths: {} });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: "MISSING_REQUIRED_FIELD" },
    });
    expect(JSON.stringify(response.body)).not.toContain(" at ");
  });

  it("returns a structured error for malformed JSON requests", async () => {
    const response = await request(app)
      .post("/api/openapi/validate")
      .set("Content-Type", "application/json")
      .send('{"openapi":');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      success: false,
      error: { code: "INVALID_JSON" },
    });
  });

  it("rejects unsupported upload extensions", async () => {
    const response = await request(app)
      .post("/api/openapi/validate")
      .attach("file", Buffer.from(validYaml), {
        filename: "openapi.txt",
        contentType: "text/plain",
      });

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe("UNSUPPORTED_FILE_TYPE");
  });

  it("rejects multipart fields not needed for specification uploads", async () => {
    const response = await request(app)
      .post("/api/openapi/validate")
      .field("unexpected", "value")
      .attach("file", Buffer.from(validYaml), {
        filename: "openapi.yaml",
        contentType: "application/yaml",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_UPLOAD");
  });

  it("rejects oversized uploads", async () => {
    const response = await request(app)
      .post("/api/openapi/validate")
      .attach("file", Buffer.alloc(2 * 1024 * 1024 + 1), {
        filename: "openapi.json",
        contentType: "application/json",
      });

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe("FILE_TOO_LARGE");
  });

  it("rejects empty file uploads", async () => {
    const response = await request(app)
      .post("/api/openapi/validate")
      .attach("file", Buffer.alloc(0), {
        filename: "openapi.yaml",
        contentType: "application/yaml",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("EMPTY_INPUT");
  });

  it("preserves the health endpoint", async () => {
    const response = await request(app).get("/api/health");

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      success: false,
      server: { status: "available" },
      database: { status: "disconnected" },
    });

    const readyApp = createApp({ isDatabaseConnected: () => true });
    const readyResponse = await request(readyApp).get("/api/health");
    expect(readyResponse.status).toBe(200);
    expect(readyResponse.body.database.status).toBe("connected");
  });
});
