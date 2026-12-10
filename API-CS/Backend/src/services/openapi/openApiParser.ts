import SwaggerParser from "@apidevtools/swagger-parser";
import { JSON_SCHEMA, load } from "js-yaml";
import type { OpenAPI } from "openapi-types";
import { z } from "zod";
import {
  OpenApiValidationError,
  type OpenApiValidationDetail,
  type OpenApiValidationResult,
} from "../../types/openapi";

export type OpenApiInputFormat = "json" | "yaml";

const MAX_DOCUMENT_DEPTH = 256;
const MAX_DOCUMENT_NODES = 100_000;
const MAX_REFERENCE_DETAILS = 100;

type ValidatedOpenApiDocument = Record<string, unknown> & {
  openapi: string;
  info: Record<string, unknown>;
  paths: Record<string, unknown>;
};

const httpMethods = new Set([
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
]);

const recordSchema = z.record(z.string(), z.unknown());

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function detail(path: string, message: string): OpenApiValidationDetail {
  return { path: path.slice(0, 300), message: message.slice(0, 300) };
}

function childPath(parent: string, child: string): string {
  const separator = parent && !child.startsWith("[") ? "." : "";
  return `${parent}${separator}${child}`.slice(0, 300);
}

function rejectDocument(path: string, message: string): never {
  throw new OpenApiValidationError(
    "INVALID_DOCUMENT",
    message,
    400,
    [detail(path.slice(0, 300), message)],
  );
}

function parseText(source: string, format: OpenApiInputFormat): unknown {
  if (source.trim().length === 0) {
    throw new OpenApiValidationError("EMPTY_INPUT", "The OpenAPI specification is empty.");
  }

  try {
    return format === "json"
      ? JSON.parse(source)
      : load(source, { schema: JSON_SCHEMA });
  } catch {
    const code = format === "json" ? "INVALID_JSON" : "INVALID_YAML";
    const label = format === "json" ? "JSON" : "YAML";
    throw new OpenApiValidationError(code, `The ${label} specification could not be parsed.`);
  }
}

function assertJsonCompatible(value: unknown): void {
  type Frame =
    | { kind: "visit"; value: unknown; path: string; depth: number }
    | { kind: "leave"; value: object };

  const active = new WeakSet<object>();
  const stack: Frame[] = [{ kind: "visit", value, path: "", depth: 0 }];
  let nodeCount = 0;

  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) continue;
    if (frame.kind === "leave") {
      active.delete(frame.value);
      continue;
    }

    nodeCount += 1;
    if (nodeCount > MAX_DOCUMENT_NODES) {
      rejectDocument(frame.path, "The OpenAPI document contains too many values.");
    }
    if (frame.depth > MAX_DOCUMENT_DEPTH) {
      rejectDocument(frame.path, "The OpenAPI document exceeds the maximum nesting depth.");
    }

    const current = frame.value;
    if (
      current === null ||
      typeof current === "string" ||
      typeof current === "boolean" ||
      (typeof current === "number" && Number.isFinite(current))
    ) {
      continue;
    }

    if (Array.isArray(current)) {
      if (active.has(current)) {
        rejectDocument(frame.path, "The OpenAPI document must not contain circular references.");
      }
      const keys = Object.keys(current);
      const validArrayKeys = keys.every(
        (key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < current.length,
      );
      if (
        Object.getPrototypeOf(current) !== Array.prototype ||
        Object.getOwnPropertyNames(current).length !== current.length + 1 ||
        keys.length !== current.length ||
        !validArrayKeys ||
        Object.getOwnPropertySymbols(current).length > 0
      ) {
        rejectDocument(frame.path, "The OpenAPI document contains a non-JSON array.");
      }

      active.add(current);
      stack.push({ kind: "leave", value: current });
      for (let index = current.length - 1; index >= 0; index -= 1) {
        const descriptor = Object.getOwnPropertyDescriptor(current, String(index));
        if (!descriptor || !("value" in descriptor)) {
          rejectDocument(childPath(frame.path, `[${index}]`), "Array accessors are not supported.");
        }
        stack.push({
          kind: "visit",
          value: descriptor.value,
          path: childPath(frame.path, `[${index}]`),
          depth: frame.depth + 1,
        });
      }
      continue;
    }

    if (!isRecord(current)) {
      rejectDocument(frame.path, "The OpenAPI document must contain only JSON-compatible values.");
    }
    if (
      (Object.getPrototypeOf(current) !== Object.prototype && Object.getPrototypeOf(current) !== null) ||
      Object.getOwnPropertyNames(current).length !== Object.keys(current).length ||
      Object.getOwnPropertySymbols(current).length > 0
    ) {
      rejectDocument(frame.path, "The OpenAPI document must contain only plain JSON objects.");
    }
    if (active.has(current)) {
      rejectDocument(frame.path, "The OpenAPI document must not contain circular references.");
    }

    active.add(current);
    stack.push({ kind: "leave", value: current });
    const keys = Object.keys(current);
    for (let index = keys.length - 1; index >= 0; index -= 1) {
      const key = keys[index];
      if (key === undefined) continue;
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (!descriptor || !("value" in descriptor)) {
        rejectDocument(childPath(frame.path, key), "Object accessors are not supported.");
      }
      stack.push({
        kind: "visit",
        value: descriptor.value,
        path: childPath(frame.path, key),
        depth: frame.depth + 1,
      });
    }
  }
}

function validateDocumentShape(value: unknown): asserts value is ValidatedOpenApiDocument {
  const parsed = recordSchema.safeParse(value);
  if (!parsed.success) {
    throw new OpenApiValidationError(
      "INVALID_DOCUMENT",
      "The OpenAPI document must be a JSON object.",
    );
  }

  const document = parsed.data;
  if (typeof document.openapi !== "string" || document.openapi.trim() === "") {
    throw new OpenApiValidationError(
      "MISSING_OPENAPI_VERSION",
      "The required OpenAPI version field is missing or invalid.",
      400,
      [detail("openapi", "Expected a non-empty version string.")],
    );
  }

  if (!/^3\.\d+\.\d+$/.test(document.openapi)) {
    throw new OpenApiValidationError(
      "UNSUPPORTED_OPENAPI_VERSION",
      "Only OpenAPI 3.x specifications are supported.",
      400,
      [detail("openapi", `Received version "${document.openapi}".`)],
    );
  }

  if (!isRecord(document.info)) {
    throw new OpenApiValidationError(
      "MISSING_REQUIRED_FIELD",
      "The required OpenAPI info object is missing or invalid.",
      400,
      [detail("info", "Expected an object containing title and version.")],
    );
  }

  const infoDetails: OpenApiValidationDetail[] = [];
  for (const field of ["title", "version"] as const) {
    if (typeof document.info[field] !== "string" || document.info[field].trim() === "") {
      infoDetails.push(detail(`info.${field}`, "Expected a non-empty string."));
    }
  }
  if (infoDetails.length > 0) {
    throw new OpenApiValidationError(
      "MISSING_REQUIRED_FIELD",
      "The OpenAPI info object must include a title and version.",
      400,
      infoDetails,
    );
  }

  if (!isRecord(document.paths)) {
    throw new OpenApiValidationError(
      "MISSING_REQUIRED_FIELD",
      "The required OpenAPI paths object is missing or invalid.",
      400,
      [detail("paths", "Expected an object keyed by API path.")],
    );
  }

  for (const [path, pathItem] of Object.entries(document.paths)) {
    if (!path.startsWith("/") || !isRecord(pathItem)) {
      throw new OpenApiValidationError(
        "INVALID_PATH",
        "The OpenAPI paths object contains an invalid path item.",
        400,
        [detail(`paths.${path}`, "Expected a slash-prefixed path with an object value.")],
      );
    }

    for (const [method, operation] of Object.entries(pathItem)) {
      if (httpMethods.has(method.toLowerCase()) && !isRecord(operation)) {
        throw new OpenApiValidationError(
          "INVALID_OPERATION",
          "An OpenAPI operation must be an object.",
          400,
          [detail(`paths.${path}.${method}`, "Expected an operation object.")],
        );
      }
    }
  }
}

function rejectExternalReferences(document: Record<string, unknown>): void {
  const references: OpenApiValidationDetail[] = [];
  const visited = new WeakSet<object>();
  const stack: Array<{ value: unknown; path: string }> = [{ value: document, path: "" }];
  let referenceCount = 0;

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    if (Array.isArray(current.value)) {
      if (visited.has(current.value)) continue;
      visited.add(current.value);
      for (let index = current.value.length - 1; index >= 0; index -= 1) {
        stack.push({
          value: current.value[index],
          path: childPath(current.path, `[${index}]`),
        });
      }
      continue;
    }
    if (!isRecord(current.value) || visited.has(current.value)) continue;

    visited.add(current.value);
    if (typeof current.value.$ref === "string" && !current.value.$ref.startsWith("#")) {
      referenceCount += 1;
      if (references.length < MAX_REFERENCE_DETAILS) {
        references.push(
          detail(childPath(current.path, "$ref"), "External references are not allowed."),
        );
      }
    }
    const keys = Object.keys(current.value);
    for (let index = keys.length - 1; index >= 0; index -= 1) {
      const key = keys[index];
      if (key !== undefined) {
        stack.push({
          value: current.value[key],
          path: childPath(current.path, key),
        });
      }
    }
  }

  if (references.length > 0) {
    if (referenceCount > references.length) {
      references.push(
        detail(
          "$ref",
          `${referenceCount - references.length} additional external references were omitted.`,
        ),
      );
    }
    throw new OpenApiValidationError(
      "INVALID_REFERENCE",
      "The specification contains external references, which are not supported.",
      400,
      references,
    );
  }
}

function getErrorCode(
  error: unknown,
): "INVALID_REFERENCE" | "UNSUPPORTED_OPENAPI_VERSION" | "VALIDATION_FAILED" {
  if (!(error instanceof Error)) return "VALIDATION_FAILED";
  if (/unsupported openapi version/i.test(error.message)) return "UNSUPPORTED_OPENAPI_VERSION";
  if (/reference|pointer|resolver/i.test(error.name) || /reference|pointer/i.test(error.message)) {
    return "INVALID_REFERENCE";
  }
  return "VALIDATION_FAILED";
}

function getValidationDetails(error: unknown): OpenApiValidationDetail[] | undefined {
  if (!(error instanceof Error) || error.message.length === 0) return undefined;

  const message = error.message.split(/\r?\n/, 1)[0].slice(0, 300);
  if (message.length === 0) return undefined;

  return [{ path: "$", message }];
}

function summarizeDocument(document: ValidatedOpenApiDocument): OpenApiValidationResult {
  let operationCount = 0;
  for (const pathItem of Object.values(document.paths)) {
    if (!isRecord(pathItem)) continue;
    operationCount += Object.keys(pathItem).filter((key) => httpMethods.has(key.toLowerCase())).length;
  }

  return {
    ...(typeof document.info.title === "string" ? { title: document.info.title } : {}),
    ...(typeof document.info.version === "string" ? { version: document.info.version } : {}),
    openapiVersion: document.openapi,
    pathCount: Object.keys(document.paths).length,
    operationCount,
    document,
  };
}

export async function parseOpenApiSpecification(
  input: unknown,
  format: OpenApiInputFormat = "json",
): Promise<OpenApiValidationResult> {
  if (typeof input === "string" && input.trim().length === 0) {
    throw new OpenApiValidationError("EMPTY_INPUT", "The OpenAPI specification is empty.");
  }

  const document = typeof input === "string" ? parseText(input, format) : input;
  assertJsonCompatible(document);
  validateDocumentShape(document);
  rejectExternalReferences(document);

  try {
    await SwaggerParser.validate(document as OpenAPI.Document, {
      resolve: { external: false, file: false, http: false },
      dereference: { circular: "ignore" },
      mutateInputSchema: false,
    });
  } catch (error) {
    const code = getErrorCode(error);
    throw new OpenApiValidationError(
      code,
      code === "INVALID_REFERENCE"
        ? "The specification contains an invalid reference."
        : code === "UNSUPPORTED_OPENAPI_VERSION"
          ? "The OpenAPI version is not supported by the installed Swagger Parser."
          : "The OpenAPI specification failed Swagger validation.",
      400,
      getValidationDetails(error),
    );
  }

  return summarizeDocument(document);
}
