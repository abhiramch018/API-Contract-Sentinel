import { z } from "zod";
import type {
  LiveCredential,
  LiveHttpMethod,
  LiveParameterValue,
  LiveScalar,
  LiveValidationConfig,
  LiveValidationIssue,
} from "./types";
import { LiveValidationError } from "./types";

const httpMethods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
const normalizedMethods: Record<(typeof httpMethods)[number], LiveHttpMethod> = {
  GET: "get",
  POST: "post",
  PUT: "put",
  PATCH: "patch",
  DELETE: "delete",
  HEAD: "head",
  OPTIONS: "options",
};
const scalarSchema = z.union([
  z.string().max(4096, "String parameter is too long."),
  z.number().finite(),
  z.boolean(),
]);
const parameterValueSchema: z.ZodType<LiveParameterValue> = z.union([
  scalarSchema,
  z.array(scalarSchema).max(100, "Parameter contains too many values."),
  z.record(z.string(), scalarSchema),
]);

const recordSize = (value: Record<string, unknown>, maximum: number, label: string): string | undefined =>
  Object.keys(value).length > maximum ? `${label} contains too many entries.` : undefined;

const credentialSchema: z.ZodType<LiveCredential> = z.union([
  z.string().min(1).max(8192),
  z.object({
    username: z.string().max(4096),
    password: z.string().max(8192),
  }).strict(),
]);

const requestSchema = z
  .object({
    specification: z.unknown(),
    baseUrl: z.string().min(1).max(2048).url(),
    method: z.enum(httpMethods).transform((method) => normalizedMethods[method]),
    path: z.string().min(1).max(2048).startsWith("/"),
    pathParameters: z.record(z.string(), parameterValueSchema).default({}),
    queryParameters: z.record(z.string(), parameterValueSchema).default({}),
    cookieParameters: z.record(z.string(), parameterValueSchema).default({}),
    headers: z.record(z.string(), z.string().max(8192)).default({}),
    body: z.unknown().optional(),
    requestContentType: z.string().trim().min(1).max(255).optional(),
    credentials: z.record(z.string(), credentialSchema).default({}),
  })
  .strict()
  .superRefine((request, context) => {
    const specification = request.specification;
    if (
      specification === null ||
      typeof specification !== "object" ||
      Array.isArray(specification)
    ) {
      context.addIssue({
        code: "custom",
        path: ["specification"],
        message: "Expected an OpenAPI document object.",
      });
    }

    for (const [field, entries] of [
      ["pathParameters", request.pathParameters],
      ["queryParameters", request.queryParameters],
      ["cookieParameters", request.cookieParameters],
      ["headers", request.headers],
      ["credentials", request.credentials],
    ] as const) {
      const message = recordSize(entries, 100, field);
      if (message) {
        context.addIssue({ code: "custom", path: [field], message });
      }
    }

    const seenHeaders = new Set<string>();
    for (const headerName of Object.keys(request.headers)) {
      const normalized = headerName.toLowerCase();
      if (seenHeaders.has(normalized)) {
        context.addIssue({
          code: "custom",
          path: ["headers", headerName],
          message: "Header names must not be duplicated with different casing.",
        });
      }
      seenHeaders.add(normalized);
    }

    if (/[\r\n?#]/.test(request.path)) {
      context.addIssue({
        code: "custom",
        path: ["path"],
        message: "Operation paths must not contain query, fragment, or line-break characters.",
      });
    }
  });

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseLiveValidationConfig(input: unknown): LiveValidationConfig {
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) {
    const details: LiveValidationIssue[] = parsed.error.issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      code: issue.code,
      message: issue.message,
    }));
    throw new LiveValidationError(
      "INVALID_INPUT",
      "The live validation request is invalid.",
      400,
      details,
    );
  }

  if (!isRecord(parsed.data.specification)) {
    throw new LiveValidationError(
      "INVALID_INPUT",
      "The live validation request must include an OpenAPI document.",
      400,
      [{ path: "specification", code: "INVALID_DOCUMENT", message: "Expected an object." }],
    );
  }

  const pathParameters: Record<string, LiveParameterValue> = parsed.data.pathParameters;
  const queryParameters: Record<string, LiveParameterValue> = parsed.data.queryParameters;
  const cookieParameters: Record<string, LiveParameterValue> = parsed.data.cookieParameters;
  const headers: Record<string, string> = parsed.data.headers;
  const credentials: Record<string, LiveCredential> = parsed.data.credentials;

  return {
    specification: parsed.data.specification,
    baseUrl: parsed.data.baseUrl,
    method: parsed.data.method,
    path: parsed.data.path,
    pathParameters,
    queryParameters,
    cookieParameters,
    headers,
    ...(parsed.data.body !== undefined ? { body: parsed.data.body } : {}),
    ...(parsed.data.requestContentType
      ? { requestContentType: parsed.data.requestContentType }
      : {}),
    credentials,
  };
}

export type { LiveScalar };
