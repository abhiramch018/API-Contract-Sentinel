import { z } from "zod";
import type { HttpMethod } from "../compatibility/types";
import {
  CONSUMER_TYPES,
  ConsumerManifestValidationError,
  type ConsumerManifest,
  type ConsumerManifestValidationIssue,
} from "./types";

const methodNames = [
  "get",
  "post",
  "put",
  "patch",
  "delete",
  "options",
  "head",
  "trace",
] as const;

const methodSchema = z
  .string()
  .transform((method) => method.toLowerCase())
  .pipe(z.enum(methodNames)) satisfies z.ZodType<HttpMethod>;

const nonEmptyString = z.string().trim().min(1, "Must not be empty or whitespace.");

const propertyPathSchema = nonEmptyString;

const requestParameterSchema = z
  .object({
    name: nonEmptyString,
    in: z.enum(["path", "query", "header", "cookie"]),
  })
  .strict();

const dependencyBaseSchema = z
  .object({
    method: methodSchema,
    path: nonEmptyString,
    requestParameters: z.array(requestParameterSchema).optional(),
    requestBodyProperties: z.array(propertyPathSchema).optional(),
    responseProperties: z.array(propertyPathSchema).optional(),
    responseStatusCode: z
      .string()
      .trim()
      .refine(
        (value) => /^(?:[1-5]\d\d|[1-5]XX|default)$/i.test(value.trim()),
        "Expected an HTTP status code, status class (such as 4XX), or default.",
      )
      .transform((value) => (value.toLowerCase() === "default" ? "default" : value.toUpperCase())),
    mediaType: nonEmptyString,
  })
  .partial({
    responseStatusCode: true,
    mediaType: true,
  })
  .strict();

export const consumerDependencySchema = dependencyBaseSchema.superRefine((dependency, context) => {
  const seenParameters = new Set<string>();
  for (const [index, parameter] of (dependency.requestParameters ?? []).entries()) {
    const name = parameter.in === "header" ? parameter.name.toLowerCase() : parameter.name;
    const key = `${parameter.in}\u0000${name}`;
    if (seenParameters.has(key)) {
      context.addIssue({
        code: "custom",
        path: ["requestParameters", index],
        message: `Duplicate ${parameter.in} parameter '${parameter.name}'.`,
      });
    }
    seenParameters.add(key);
  }

  for (const field of ["requestBodyProperties", "responseProperties"] as const) {
    const seenProperties = new Set<string>();
    for (const [index, propertyPath] of (dependency[field] ?? []).entries()) {
      if (seenProperties.has(propertyPath)) {
        context.addIssue({
          code: "custom",
          path: [field, index],
          message: `Duplicate property path '${propertyPath}'.`,
        });
      }
      seenProperties.add(propertyPath);
    }
  }
});

export const consumerManifestSchema = z
  .object({
    consumerId: z.string().trim().min(1, "Consumer ID is required."),
    name: z.string().trim().min(1, "Consumer name is required."),
    type: z.enum(CONSUMER_TYPES),
    description: z.string().optional(),
    dependencies: z.array(consumerDependencySchema),
  })
  .strict()
  .superRefine((manifest, context) => {
    const seenDependencies = new Set<string>();
    for (const [index, dependency] of manifest.dependencies.entries()) {
      const identity = JSON.stringify([
        dependency.method,
        dependency.path,
        dependency.responseStatusCode ?? "",
        dependency.mediaType?.toLowerCase() ?? "",
      ]);
      if (seenDependencies.has(identity)) {
        context.addIssue({
          code: "custom",
          path: ["dependencies", index],
          message: "Duplicate dependency declaration for the same operation and response selector.",
        });
      }
      seenDependencies.add(identity);
    }
  });

export function validateConsumerManifest(input: unknown): ConsumerManifest {
  const result = consumerManifestSchema.safeParse(input);
  if (!result.success) {
    throw new ConsumerManifestValidationError(toValidationIssues(result.error.issues));
  }
  return result.data;
}

export function validateConsumerManifests(input: unknown): ConsumerManifest[] {
  const result = z.array(consumerManifestSchema).safeParse(input);
  if (!result.success) {
    throw new ConsumerManifestValidationError(toValidationIssues(result.error.issues));
  }

  const seenConsumerIds = new Set<string>();
  const duplicateIssues: ConsumerManifestValidationIssue[] = [];
  for (const [index, manifest] of result.data.entries()) {
    if (seenConsumerIds.has(manifest.consumerId)) {
      duplicateIssues.push({
        path: `[${index}].consumerId`,
        code: "DUPLICATE_CONSUMER_ID",
        message: `Consumer ID '${manifest.consumerId}' is duplicated.`,
      });
    }
    seenConsumerIds.add(manifest.consumerId);
  }

  if (duplicateIssues.length > 0) {
    throw new ConsumerManifestValidationError(duplicateIssues);
  }
  return result.data;
}

function toValidationIssues(
  issues: ReadonlyArray<{ path: PropertyKey[]; code: string; message: string }>,
): ConsumerManifestValidationIssue[] {
  return issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    code: issue.code,
    message: issue.message,
  }));
}
