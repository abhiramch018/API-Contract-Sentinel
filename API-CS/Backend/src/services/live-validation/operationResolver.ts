import type {
  LiveHttpMethod,
  ResolvedLiveOperation,
  ResolvedParameter,
} from "./types";
import { LiveValidationError } from "./types";
import type { OpenApiDocument } from "../compatibility/types";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function invalidSpecification(path: string, message: string): never {
  throw new LiveValidationError(
    "INVALID_SPECIFICATION",
    "The selected OpenAPI operation is not valid for live validation.",
    400,
    [{ path, code: "INVALID_SPECIFICATION", message }],
  );
}

export function resolveLocalObjectReference(
  value: unknown,
  document: OpenApiDocument,
  path: string,
): JsonRecord {
  if (!isRecord(value)) invalidSpecification(path, "Expected an OpenAPI object.");

  let current = value;
  const seen = new Set<string>();
  for (let depth = 0; Object.hasOwn(current, "$ref"); depth += 1) {
    if (depth >= 64) invalidSpecification(path, "Reference chain exceeds the supported depth.");
    const reference = current.$ref;
    if (typeof reference !== "string" || !reference.startsWith("#/")) {
      invalidSpecification(path, "Only valid local JSON Pointer references are supported.");
    }
    if (seen.has(reference)) invalidSpecification(path, "The reference contains a cycle.");
    seen.add(reference);

    let tokens: string[];
    try {
      tokens = reference
        .slice(2)
        .split("/")
        .map((token) => decodeURIComponent(token).replace(/~1/g, "/").replace(/~0/g, "~"));
    } catch {
      invalidSpecification(path, "The local reference pointer is malformed.");
    }

    let target: unknown = document;
    for (const token of tokens) {
      if (Array.isArray(target)) {
        if (!/^(0|[1-9]\d*)$/.test(token)) {
          invalidSpecification(path, "The local reference pointer is unresolved.");
        }
        target = target[Number(token)];
      } else if (isRecord(target) && Object.hasOwn(target, token)) {
        target = target[token];
      } else {
        invalidSpecification(path, "The local reference pointer is unresolved.");
      }
    }
    if (!isRecord(target)) invalidSpecification(path, "The local reference must resolve to an object.");
    if (Object.keys(current).some((key) => key !== "$ref")) {
      invalidSpecification(path, "Reference siblings are not supported for this OpenAPI object.");
    }
    current = target;
  }
  return current;
}

function parameterKey(location: string, name: string): string {
  const normalizedName = location === "header" ? name.toLowerCase() : name;
  return `${location}\u0000${normalizedName}`;
}

function isParameterLocation(
  value: string,
): value is ResolvedParameter["location"] {
  return value === "path" || value === "query" || value === "header" || value === "cookie";
}

function resolveParameters(
  value: unknown,
  document: OpenApiDocument,
  path: string,
): Map<string, ResolvedParameter> {
  if (value === undefined) return new Map();
  if (!Array.isArray(value)) invalidSpecification(path, "Parameters must be an array.");

  const parameters = new Map<string, ResolvedParameter>();
  value.forEach((candidate, index) => {
    const definition = resolveLocalObjectReference(candidate, document, `${path}[${index}]`);
    const name = definition.name;
    const location = definition.in;
    if (
      typeof name !== "string" ||
      name.trim().length === 0 ||
      typeof location !== "string" ||
      !isParameterLocation(location)
    ) {
      invalidSpecification(`${path}[${index}]`, "Parameter name or location is invalid.");
    }
    const key = parameterKey(location, name);
    if (parameters.has(key)) {
      invalidSpecification(`${path}[${index}]`, "Duplicate parameter declarations conflict.");
    }
    if (location === "path" && definition.required !== true) {
      invalidSpecification(`${path}[${index}].required`, "Path parameters must be required.");
    }
    parameters.set(key, {
      name,
      location,
      required: location === "path" || definition.required === true,
      definition,
    });
  });
  return parameters;
}

function validatePathParameters(
  path: string,
  parameters: ReadonlyMap<string, ResolvedParameter>,
): void {
  const templateNames = [...path.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]);
  if (/[{}]/.test(path.replace(/\{[^{}]+\}/g, ""))) {
    invalidSpecification(path, "The path template contains malformed parameter braces.");
  }
  const declaredNames = [...parameters.values()]
    .filter((parameter) => parameter.location === "path")
    .map((parameter) => parameter.name);
  if (
    templateNames.length !== new Set(templateNames).size ||
    templateNames.some((name) => !declaredNames.includes(name)) ||
    declaredNames.some((name) => !templateNames.includes(name))
  ) {
    invalidSpecification(path, "Path template parameters must match declared path parameters.");
  }
}

export function resolveOperation(
  document: OpenApiDocument,
  method: LiveHttpMethod,
  path: string,
): ResolvedLiveOperation {
  const paths = isRecord(document.paths) ? document.paths : undefined;
  if (!paths) invalidSpecification("paths", "The OpenAPI paths object is missing or malformed.");
  const rawPathItem = paths[path];
  if (rawPathItem === undefined) {
    throw new LiveValidationError(
      "OPERATION_NOT_FOUND",
      "The requested OpenAPI path was not found.",
      404,
      [{ path, code: "PATH_NOT_FOUND", message: "No matching OpenAPI path exists." }],
    );
  }
  const pathItem = resolveLocalObjectReference(
    rawPathItem,
    document,
    `paths.${path}`,
  );

  const operationValue = pathItem[method];
  if (operationValue === undefined) {
    throw new LiveValidationError(
      "OPERATION_NOT_FOUND",
      "The requested OpenAPI operation was not found.",
      404,
      [{ path, code: "OPERATION_NOT_FOUND", message: `No ${method.toUpperCase()} operation exists.` }],
    );
  }
  if (!isRecord(operationValue)) {
    invalidSpecification(`paths.${path}.${method}`, "The operation object is malformed.");
  }

  const pathParameters = resolveParameters(
    pathItem.parameters,
    document,
    `paths.${path}.parameters`,
  );
  const operationParameters = resolveParameters(
    operationValue.parameters,
    document,
    `paths.${path}.${method}.parameters`,
  );
  for (const [key, parameter] of operationParameters) pathParameters.set(key, parameter);
  validatePathParameters(path, pathParameters);

  const responses = isRecord(operationValue.responses) ? operationValue.responses : undefined;
  if (!responses) invalidSpecification(`paths.${path}.${method}.responses`, "Responses are missing.");

  let requestBody: JsonRecord | undefined;
  if (operationValue.requestBody !== undefined) {
    requestBody = resolveLocalObjectReference(
      operationValue.requestBody,
      document,
      `paths.${path}.${method}.requestBody`,
    );
  }

  return {
    document,
    path,
    method,
    operation: operationValue,
    pathItem,
    parameters: pathParameters,
    ...(requestBody ? { requestBody } : {}),
    responses,
  };
}

export function isHttpMethod(value: string): value is LiveHttpMethod {
  return ["get", "post", "put", "patch", "delete", "head", "options"].includes(value);
}
