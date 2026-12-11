import { performance } from "node:perf_hooks";
import { parseOpenApiSpecification } from "../openapi/openApiParser";
import { executeHttpRequest } from "./httpTransport";
import { resolveOperation } from "./operationResolver";
import { buildLiveRequest } from "./requestBuilder";
import { validateLiveResponse } from "./responseValidator";
import type {
  LiveTransportRequest,
  LiveTransportResponse,
  LiveValidationConfig,
  LiveValidationDiagnostic,
  LiveValidationReport,
} from "./types";
import { LiveValidationError } from "./types";
import { approveTargetUrl, parseOriginAllowlist, parsePrivateAddressAllowlist } from "./targetUrlPolicy";
import type { TargetPolicyOptions } from "./targetUrlPolicy";
import { createLiveValidationReport } from "./validationReport";
import { parseLiveValidationConfig } from "./validationSchema";
import { OpenApiValidationError } from "../../types/openapi";

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_RESPONSE_BYTES = 1_048_576;

function environmentInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw);
  return Number.isInteger(parsed) ? parsed : Number.NaN;
}

export interface LiveValidationRunOptions {
  targetPolicy?: TargetPolicyOptions;
  transport?: (request: LiveTransportRequest) => Promise<LiveTransportResponse>;
  timeoutMs?: number;
  maxResponseBytes?: number;
  signal?: AbortSignal;
  now?: () => Date;
  monotonicNow?: () => number;
}

function createDefaultTargetPolicy(): TargetPolicyOptions {
  try {
    return {
      allowedOrigins: parseOriginAllowlist(process.env.LIVE_VALIDATION_ALLOWED_ORIGINS),
      allowedPrivateAddresses: parsePrivateAddressAllowlist(
        process.env.LIVE_VALIDATION_ALLOWED_PRIVATE_IPS,
      ),
    };
  } catch {
    throw new LiveValidationError(
      "INTERNAL_ERROR",
      "Live validation network policy configuration is invalid.",
      500,
    );
  }
}

function boundedInteger(value: number, minimum: number, maximum: number, name: string): number {
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new LiveValidationError(
      "INVALID_REQUEST_CONFIGURATION",
      `The configured ${name} is outside the supported range.`,
      500,
    );
  }
  return value;
}

function safeSpecificationError(error: OpenApiValidationError): LiveValidationError {
  return new LiveValidationError(
    "INVALID_SPECIFICATION",
    "The OpenAPI specification could not be validated for live execution.",
    400,
    error.details?.map((detail) => ({
      path: detail.path.slice(0, 300),
      code: error.code,
      message: "OpenAPI validation failed at this document location.",
    })),
  );
}

function validateTransportResponse(
  response: LiveTransportResponse,
  maxResponseBytes: number,
): void {
  if (
    response === null ||
    typeof response !== "object" ||
    !Number.isInteger(response.statusCode) ||
    response.statusCode < 100 ||
    response.statusCode > 599 ||
    !Buffer.isBuffer(response.body) ||
    response.headers === null ||
    typeof response.headers !== "object" ||
    Array.isArray(response.headers)
  ) {
    throw new LiveValidationError(
      "INVALID_RESPONSE",
      "The HTTP transport returned a malformed response.",
      502,
    );
  }
  if (response.body.byteLength > maxResponseBytes) {
    throw new LiveValidationError(
      "RESPONSE_TOO_LARGE",
      "The target response exceeded the configured size limit.",
      502,
    );
  }
}

export async function runLiveValidation(
  input: unknown,
  options: LiveValidationRunOptions = {},
): Promise<LiveValidationReport> {
  const config: LiveValidationConfig = parseLiveValidationConfig(input);
  const startedAt = (options.now ?? (() => new Date()))();
  const startTime = (options.monotonicNow ?? (() => performance.now()))();
  const targetPolicy = options.targetPolicy ?? createDefaultTargetPolicy();
  if (targetPolicy.allowedOrigins.size === 0) {
    throw new LiveValidationError(
      "LIVE_VALIDATION_DISABLED",
      "Live API validation is disabled because no target origins are allowlisted.",
      503,
    );
  }

  let specification: LiveValidationConfig["specification"];
  try {
    const parsed = await parseOpenApiSpecification(config.specification);
    specification = parsed.document;
  } catch (error) {
    if (error instanceof OpenApiValidationError) throw safeSpecificationError(error);
    throw error;
  }

  const normalizedConfig: LiveValidationConfig = {
    ...config,
    specification,
  };
  const operation = resolveOperation(specification, config.method, config.path);
  const prepared = buildLiveRequest(normalizedConfig, operation);
  const approvedTarget = await approveTargetUrl(config.baseUrl, targetPolicy);
  const timeoutMs = boundedInteger(
    options.timeoutMs ?? environmentInteger("LIVE_VALIDATION_TIMEOUT_MS", DEFAULT_TIMEOUT_MS),
    100,
    30_000,
    "request timeout",
  );
  const maxResponseBytes = boundedInteger(
    options.maxResponseBytes ??
      environmentInteger("LIVE_VALIDATION_MAX_RESPONSE_BYTES", DEFAULT_MAX_RESPONSE_BYTES),
    1_024,
    2 * 1024 * 1024,
    "response size limit",
  );
  const transport = options.transport ?? executeHttpRequest;
  const transportResponse = await transport({
    target: approvedTarget,
    method: config.method,
    pathAndQuery: `${prepared.url.pathname}${prepared.url.search}`,
    headers: prepared.headers,
    ...(prepared.body ? { body: prepared.body } : {}),
    timeoutMs,
    maxResponseBytes,
    ...(options.signal ? { signal: options.signal } : {}),
  });
  validateTransportResponse(transportResponse, maxResponseBytes);

  const validation = validateLiveResponse(operation, transportResponse);
  const diagnostics: LiveValidationDiagnostic[] = [
    ...prepared.diagnostics,
    ...validation.diagnostics,
  ];
  const endTime = (options.monotonicNow ?? (() => performance.now()))();
  return createLiveValidationReport({
    operation: { method: config.method, path: config.path },
    target: approvedTarget.url.origin,
    startedAt,
    durationMs: endTime - startTime,
    actualStatusCode: transportResponse.statusCode,
    ...(validation.expectedStatusCode
      ? { expectedStatusCode: validation.expectedStatusCode }
      : {}),
    ...(validation.actualContentType
      ? { actualContentType: validation.actualContentType }
      : {}),
    expectedContentTypes: validation.expectedContentTypes
      .slice(0, 100)
      .map((contentType) => contentType.slice(0, 255)),
    checks: validation.checks,
    diagnostics,
  });
}
