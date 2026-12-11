import { resolveLocalObjectReference } from "./operationResolver";
import { validateValueAgainstSchema } from "./schemaValidator";
import { createLiveCheck } from "./validationReport";
import type {
  LiveValidationCheck,
  LiveValidationDiagnostic,
  ResolvedLiveOperation,
} from "./types";

type JsonRecord = Record<string, unknown>;

export interface HeaderValidationResult {
  checks: LiveValidationCheck[];
  diagnostics: LiveValidationDiagnostic[];
}

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function responseHeaderValue(
  headers: Readonly<Record<string, string | readonly string[] | undefined>>,
  name: string,
): string | readonly string[] | undefined {
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

function coerceHeaderValue(value: string | readonly string[], schema: unknown): unknown {
  const text = typeof value === "string" ? value : value.join(",");
  if (!isRecord(schema)) return text;
  if (schema.type === "integer" && /^-?\d+$/.test(text)) return Number(text);
  if (schema.type === "number" && text.trim() !== "" && Number.isFinite(Number(text))) {
    return Number(text);
  }
  if (schema.type === "boolean" && (text === "true" || text === "false")) return text === "true";
  if (schema.type === "array") return text.split(",");
  if (schema.type === "object") return undefined;
  return text;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export function validateResponseHeaders(
  operation: ResolvedLiveOperation,
  response: JsonRecord | undefined,
  actualHeaders: Readonly<Record<string, string | readonly string[] | undefined>>,
): HeaderValidationResult {
  const checks: LiveValidationCheck[] = [];
  const diagnostics: LiveValidationDiagnostic[] = [];
  if (!response || !isRecord(response.headers)) return { checks, diagnostics };

  for (const [name, rawDefinition] of Object.entries(response.headers).sort(([left], [right]) =>
    compareText(left, right),
  )) {
    const definition = resolveLocalObjectReference(
      rawDefinition,
      operation.document,
      `responses.headers.${name}`,
    );
    const actual = responseHeaderValue(actualHeaders, name);
    const required = definition.required === true;
    if (actual === undefined && !required) continue;

    const headerPath = `headers.${name}`;
    if (actual === undefined) {
      checks.push(
        createLiveCheck({
          category: "RESPONSE_HEADER",
          identity: name.toLowerCase(),
          status: "FAIL",
          severity: "HIGH",
          message: `Required response header '${name}' is missing.`,
          path: headerPath,
          expected: "Present",
          actual: "Missing",
        }),
      );
      continue;
    }

    let issues = false;
    const schema = definition.schema;
    if (schema !== undefined) {
      const resolvedSchema = isRecord(schema)
        ? resolveLocalObjectReference(schema, operation.document, `${headerPath}.schema`)
        : schema;
      const coerced = coerceHeaderValue(actual, resolvedSchema);
      if (coerced === undefined) {
        diagnostics.push({
          code: "UNSUPPORTED_RESPONSE_HEADER_SCHEMA",
          message: `The response header '${name}' uses an unsupported object schema.`,
          path: headerPath,
          severity: "WARNING",
        });
      } else {
        const result = validateValueAgainstSchema(
          coerced,
          schema,
          operation.document,
          headerPath,
        );
        issues = result.issues.length > 0;
        diagnostics.push(
          ...result.diagnostics.map((diagnostic) => ({
            code: diagnostic.code,
            message: diagnostic.message,
            path: diagnostic.path,
            severity: "WARNING" as const,
          })),
        );
      }
    } else if (definition.content !== undefined) {
      diagnostics.push({
        code: "UNSUPPORTED_RESPONSE_HEADER_CONTENT",
        message: `Content-based validation for response header '${name}' is not supported.`,
        path: headerPath,
        severity: "WARNING",
      });
    }

    checks.push(
      createLiveCheck({
        category: "RESPONSE_HEADER",
        identity: name.toLowerCase(),
        status: issues ? "FAIL" : "PASS",
        severity: issues ? "HIGH" : "INFO",
        message: issues
          ? `Response header '${name}' does not match its declared schema.`
          : `Response header '${name}' is present and satisfies supported constraints.`,
        path: headerPath,
        expected: schema === undefined ? "Present" : "Declared header schema",
        actual: "Present; value redacted",
      }),
    );
  }
  return { checks, diagnostics };
}
