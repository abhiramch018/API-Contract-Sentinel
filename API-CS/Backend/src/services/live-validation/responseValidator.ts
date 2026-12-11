import { contentTypeMatches, normalizeContentType, validateContentType } from "./contentTypeValidator";
import { validateResponseHeaders } from "./headerValidator";
import { validateValueAgainstSchema } from "./schemaValidator";
import { selectResponseDefinition, validateStatus } from "./statusValidator";
import { createLiveCheck } from "./validationReport";
import type {
  LiveTransportResponse,
  LiveValidationCheck,
  LiveValidationDiagnostic,
  ResolvedLiveOperation,
} from "./types";
import { LiveValidationError } from "./types";

type JsonRecord = Record<string, unknown>;

export interface ResponseValidationResult {
  checks: LiveValidationCheck[];
  diagnostics: LiveValidationDiagnostic[];
  expectedStatusCode?: string;
  actualContentType?: string;
  expectedContentTypes: string[];
}

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function headerValue(
  headers: LiveTransportResponse["headers"],
  name: string,
): string | readonly string[] | undefined {
  const foundName = Object.keys(headers).find((key) => key.toLowerCase() === name.toLowerCase());
  return foundName ? headers[foundName] : undefined;
}

function oneHeaderValue(
  headers: LiveTransportResponse["headers"],
  name: string,
): string | undefined {
  const value = headerValue(headers, name);
  if (typeof value === "string") return value;
  return Array.isArray(value) && value.length === 1 ? value[0] : undefined;
}

function jsonMediaType(value: string): boolean {
  const mediaType = normalizeContentType(value);
  return mediaType === "application/json" || mediaType?.endsWith("+json") === true;
}

function textMediaType(value: string): boolean {
  return normalizeContentType(value)?.startsWith("text/") === true;
}

function chooseMediaType(
  content: JsonRecord,
  actualContentType: string | undefined,
  allowFallback: boolean,
): { mediaType: string; definition: JsonRecord } | undefined {
  const entries = Object.entries(content)
    .filter((entry): entry is [string, JsonRecord] => isRecord(entry[1]))
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
  if (actualContentType) {
    const matches = entries.filter(([mediaType]) =>
      contentTypeMatches(normalizeContentType(mediaType) ?? "", actualContentType),
    );
    matches.sort(([left], [right]) => {
      const leftExact = normalizeContentType(left) === actualContentType ? 0 : 1;
      const rightExact = normalizeContentType(right) === actualContentType ? 0 : 1;
      return leftExact - rightExact || (left < right ? -1 : left > right ? 1 : 0);
    });
    const selected = matches[0];
    return selected ? { mediaType: selected[0], definition: selected[1] } : undefined;
  }
  if (!allowFallback) return undefined;
  const selected = entries.length === 1 ? entries[0] : undefined;
  return selected ? { mediaType: selected[0], definition: selected[1] } : undefined;
}

function decodeUtf8(body: Buffer): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(body);
}

function responseBodyForbidden(operation: ResolvedLiveOperation, statusCode: number): boolean {
  return (
    operation.method === "head" ||
    statusCode === 204 ||
    statusCode === 304 ||
    (statusCode >= 100 && statusCode < 200)
  );
}

export function validateLiveResponse(
  operation: ResolvedLiveOperation,
  response: LiveTransportResponse,
): ResponseValidationResult {
  const checks: LiveValidationCheck[] = [];
  const diagnostics: LiveValidationDiagnostic[] = [];
  const selectedResponse = selectResponseDefinition(operation, response.statusCode);
  checks.push(validateStatus(selectedResponse, response.statusCode));

  const responseContent = selectedResponse && isRecord(selectedResponse.definition.content)
    ? selectedResponse.definition.content
    : undefined;
  const expectedContentTypes = responseContent ? Object.keys(responseContent).sort() : [];
  const bodyDeclared = expectedContentTypes.length > 0;
  const rawContentType = headerValue(response.headers, "content-type");
  const contentType = validateContentType(
    expectedContentTypes,
    rawContentType,
    selectedResponse !== undefined,
    bodyDeclared && !responseBodyForbidden(operation, response.statusCode),
  );
  checks.push(contentType.check);
  diagnostics.push(...contentType.diagnostics);

  const rawContentEncoding = headerValue(response.headers, "content-encoding");
  const contentEncodings = rawContentEncoding === undefined
    ? []
    : Array.isArray(rawContentEncoding)
      ? rawContentEncoding
      : [rawContentEncoding];
  if (
    contentEncodings.length > 1 ||
    (contentEncodings[0] !== undefined &&
      contentEncodings[0].trim().toLowerCase() !== "identity")
  ) {
    throw new LiveValidationError(
      "UNSUPPORTED_CONTENT_ENCODING",
      "The target used an unsupported response content encoding.",
      502,
    );
  }

  const headerValidation = validateResponseHeaders(
    operation,
    selectedResponse?.definition,
    response.headers,
  );
  checks.push(...headerValidation.checks);
  diagnostics.push(...headerValidation.diagnostics);

  const noBodyExpected = responseBodyForbidden(operation, response.statusCode);
  if (noBodyExpected) {
    checks.push(
      createLiveCheck({
        category: "RESPONSE_BODY",
        identity: "body-presence",
        status: response.body.byteLength === 0 ? "PASS" : "FAIL",
        severity: response.body.byteLength === 0 ? "INFO" : "HIGH",
        message: response.body.byteLength === 0
          ? "The response correctly contains no body for this operation or status."
          : "The response contains a body where HTTP semantics prohibit one.",
        expected: "No body",
        actual: response.body.byteLength === 0 ? "Empty" : "Non-empty",
      }),
    );
    return {
      checks,
      diagnostics,
      ...(selectedResponse ? { expectedStatusCode: selectedResponse.key } : {}),
      ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
      expectedContentTypes,
    };
  }

  if (!selectedResponse) {
    checks.push(
      createLiveCheck({
        category: "RESPONSE_BODY",
        identity: "schema-evaluation",
        status: "WARNING",
        severity: "MEDIUM",
        message: "The response body was not validated because no OpenAPI response matched the status.",
        expected: "Declared response schema",
        actual: response.body.byteLength === 0 ? "Empty" : "Present; content omitted",
      }),
    );
    return {
      checks,
      diagnostics,
      ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
      expectedContentTypes,
    };
  }

  if (!responseContent || Object.keys(responseContent).length === 0) {
    const hasBody = response.body.byteLength > 0;
    checks.push(
      createLiveCheck({
        category: "RESPONSE_BODY",
        identity: "body-presence",
        status: hasBody ? "FAIL" : "PASS",
        severity: hasBody ? "HIGH" : "INFO",
        message: hasBody
          ? "The response contains a body, but the selected OpenAPI response declares no content."
          : "The response correctly contains no body for the selected OpenAPI response.",
        expected: "No body",
        actual: hasBody ? "Non-empty" : "Empty",
      }),
    );
    return {
      checks,
      diagnostics,
      expectedStatusCode: selectedResponse.key,
      ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
      expectedContentTypes,
    };
  }

  if (response.body.byteLength === 0) {
    checks.push(
      createLiveCheck({
        category: "RESPONSE_BODY",
        identity: "body-presence",
        status: "FAIL",
        severity: "HIGH",
        message: "The response body is empty, but the selected response declares content.",
        expected: "Non-empty body",
        actual: "Empty",
      }),
    );
    return {
      checks,
      diagnostics,
      expectedStatusCode: selectedResponse.key,
      ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
      expectedContentTypes,
    };
  }

  const mediaSelection = chooseMediaType(
    responseContent,
    contentType.actualContentType,
    rawContentType === undefined,
  );
  if (!mediaSelection) {
    checks.push(
      createLiveCheck({
        category: "RESPONSE_BODY",
        identity: "schema-evaluation",
        status: "WARNING",
        severity: "MEDIUM",
        message: "The response body schema was not evaluated because its media type is unsupported or mismatched.",
        expected: expectedContentTypes.map((value) => value.slice(0, 255)).join(", "),
        actual: contentType.actualContentType ?? "Invalid or missing Content-Type",
      }),
    );
    return {
      checks,
      diagnostics,
      expectedStatusCode: selectedResponse.key,
      ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
      expectedContentTypes,
    };
  }

  const actualMedia = contentType.actualContentType ?? mediaSelection.mediaType;
  const charset = oneHeaderValue(response.headers, "content-type")?.match(/;\s*charset\s*=\s*"?([^;"\s]+)/i)?.[1];
  if (charset && !["utf-8", "utf8"].includes(charset.toLowerCase())) {
    diagnostics.push({
      code: "UNSUPPORTED_CHARSET",
      message: "Only UTF-8 response text and JSON payloads are supported.",
      severity: "WARNING",
    });
    checks.push(
      createLiveCheck({
        category: "RESPONSE_BODY",
        identity: "body-decoding",
        status: "WARNING",
        severity: "MEDIUM",
        message: "The response body was not decoded because its charset is unsupported.",
        actual: "Body omitted",
      }),
    );
    return {
      checks,
      diagnostics,
      expectedStatusCode: selectedResponse.key,
      ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
      expectedContentTypes,
    };
  }

  let decodedValue: unknown;
  try {
    const text = decodeUtf8(response.body);
    if (jsonMediaType(actualMedia)) {
      decodedValue = JSON.parse(text);
    } else if (textMediaType(actualMedia)) {
      decodedValue = text;
    } else {
      checks.push(
        createLiveCheck({
          category: "RESPONSE_BODY",
          identity: "body-decoding",
          status: "WARNING",
          severity: "MEDIUM",
          message: "The response body uses a non-text media type and was not decoded.",
          expected: "JSON or text media type",
          actual: actualMedia.slice(0, 255),
        }),
      );
      return {
        checks,
        diagnostics,
        expectedStatusCode: selectedResponse.key,
        ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
        expectedContentTypes,
      };
    }
  } catch {
    checks.push(
      createLiveCheck({
        category: "RESPONSE_BODY",
        identity: "body-decoding",
        status: "FAIL",
        severity: "HIGH",
        message: "The response body is not valid UTF-8 JSON or text for its media type.",
        expected: jsonMediaType(actualMedia) ? "Valid JSON" : "Valid UTF-8 text",
        actual: "Invalid payload",
      }),
    );
    diagnostics.push({
      code: "INVALID_RESPONSE_PAYLOAD",
      message: "The response body could not be decoded using its declared media type.",
      severity: "ERROR",
    });
    return {
      checks,
      diagnostics,
      expectedStatusCode: selectedResponse.key,
      ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
      expectedContentTypes,
    };
  }

  checks.push(
    createLiveCheck({
      category: "RESPONSE_BODY",
      identity: "body-decoding",
      status: "PASS",
      severity: "INFO",
      message: jsonMediaType(actualMedia)
        ? "The response body is valid JSON."
        : "The response body is valid UTF-8 text.",
      expected: jsonMediaType(actualMedia) ? "Valid JSON" : "Valid UTF-8 text",
      actual: "Decoded",
    }),
  );

  if (mediaSelection.definition.schema === undefined) {
    diagnostics.push({
      code: "RESPONSE_SCHEMA_NOT_DECLARED",
      message: "The selected response media type does not declare a body schema.",
      severity: "WARNING",
    });
    return {
      checks,
      diagnostics,
      expectedStatusCode: selectedResponse.key,
      ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
      expectedContentTypes,
    };
  }

  const schemaResult = validateValueAgainstSchema(
    decodedValue,
    mediaSelection.definition.schema,
    operation.document,
    "$",
  );
  for (const issue of schemaResult.issues) {
    checks.push(
      createLiveCheck({
        category: "RESPONSE_SCHEMA",
        identity: `${issue.code}:${issue.path}`,
        status: "FAIL",
        severity: "HIGH",
        message: issue.message,
        path: issue.path,
        ...(issue.expected ? { expected: issue.expected } : {}),
        ...(issue.actual ? { actual: issue.actual } : {}),
      }),
    );
  }
  diagnostics.push(
    ...schemaResult.diagnostics.map((diagnostic) => ({
      code: diagnostic.code,
      message: diagnostic.message,
      path: diagnostic.path,
      severity: "WARNING" as const,
    })),
  );
  if (schemaResult.issues.length === 0 && schemaResult.diagnostics.length === 0) {
    checks.push(
      createLiveCheck({
        category: "RESPONSE_SCHEMA",
        identity: "schema-valid",
        status: "PASS",
        severity: "INFO",
        message: "The response body satisfies the selected OpenAPI schema.",
        expected: "Schema valid",
        actual: "Schema valid",
      }),
    );
  } else if (schemaResult.issues.length === 0) {
    checks.push(
      createLiveCheck({
        category: "RESPONSE_SCHEMA",
        identity: "schema-partially-evaluated",
        status: "WARNING",
        severity: "MEDIUM",
        message: "The response body could not be fully evaluated because the schema uses unsupported features.",
        expected: "Full schema validation",
        actual: "Partial validation",
      }),
    );
  }

  return {
    checks,
    diagnostics,
    expectedStatusCode: selectedResponse.key,
    ...(contentType.actualContentType ? { actualContentType: contentType.actualContentType } : {}),
    expectedContentTypes,
  };
}
