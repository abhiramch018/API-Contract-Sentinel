import { createLiveCheck } from "./validationReport";
import type { LiveValidationCheck, LiveValidationDiagnostic } from "./types";

const tokenPattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const MAX_DISPLAYED_MEDIA_TYPES = 100;

export interface ContentTypeResult {
  check: LiveValidationCheck;
  actualContentType?: string;
  expectedContentTypes: string[];
  diagnostics: LiveValidationDiagnostic[];
}

export function contentTypeMatches(range: string, actual: string): boolean {
  const [rangeType, rangeSubtype] = range.split("/");
  const [actualType, actualSubtype] = actual.split("/");
  if (!rangeType || !rangeSubtype || !actualType || !actualSubtype) return false;
  if (rangeType !== "*" && rangeType !== actualType) return false;
  if (rangeSubtype === "*") return true;
  if (rangeSubtype.startsWith("*+")) return actualSubtype.endsWith(rangeSubtype.slice(1));
  return rangeSubtype === actualSubtype;
}

export function normalizeContentType(value: string | undefined): string | undefined {
  if (!value || value.length > 1024) return undefined;
  const mediaType = value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const parts = mediaType.split("/");
  if (
    parts.length !== 2 ||
    !parts[0] ||
    !parts[1] ||
    (parts[0] !== "*" && !tokenPattern.test(parts[0])) ||
    (parts[1] !== "*" && !tokenPattern.test(parts[1]))
  ) {
    return undefined;
  }
  return mediaType;
}

export function validateContentType(
  expectedContentTypes: readonly string[],
  actualHeader: string | readonly string[] | undefined,
  responseDeclared: boolean,
  bodyExpected: boolean,
): ContentTypeResult {
  const diagnostics: LiveValidationDiagnostic[] = [];
  const actualHeaderValue = Array.isArray(actualHeader)
    ? actualHeader.length === 1
      ? actualHeader[0]
      : undefined
    : actualHeader;
  const actualContentType = typeof actualHeaderValue === "string"
    ? normalizeContentType(actualHeaderValue)
    : undefined;
  const expected = [...new Set(expectedContentTypes)].sort();
  const displayedExpected = expected.slice(0, MAX_DISPLAYED_MEDIA_TYPES);
  if (expected.length > MAX_DISPLAYED_MEDIA_TYPES) {
    diagnostics.push({
      code: "CONTENT_TYPE_LIST_LIMIT",
      message: "Only the first 100 declared media types are shown in the report.",
      severity: "WARNING",
    });
  }
  const normalizedExpected = expected
    .map((value) => ({ display: value.slice(0, 255), normalized: normalizeContentType(value) }))
    .filter(
      (entry): entry is { display: string; normalized: string } =>
        entry.normalized !== undefined,
    );

  if (expected.length !== normalizedExpected.length) {
    diagnostics.push({
      code: "UNSUPPORTED_DECLARED_MEDIA_TYPE",
      message: "One or more declared response media types could not be interpreted safely.",
      severity: "WARNING",
    });
  }

  let status: LiveValidationCheck["status"];
  let message: string;
  if (!responseDeclared) {
    status = "WARNING";
    message = "Response content type was not evaluated because no response definition matched.";
  } else if (normalizedExpected.length === 0) {
    status = bodyExpected ? "WARNING" : "PASS";
    message = bodyExpected
      ? "The response body has no declared media type."
      : "No response media type is required by the selected response.";
  } else if (!actualContentType) {
    status = "FAIL";
    message = "The response is missing a valid Content-Type header.";
  } else if (normalizedExpected.some(({ normalized }) => contentTypeMatches(normalized, actualContentType))) {
    status = "PASS";
    message = "The response Content-Type matches a declared media type.";
  } else {
    status = "FAIL";
    message = "The response Content-Type does not match any declared media type.";
  }

  return {
    check: createLiveCheck({
      category: "CONTENT_TYPE",
      identity: "content-type",
      status,
      severity: status === "FAIL" ? "HIGH" : status === "WARNING" ? "MEDIUM" : "INFO",
      message,
      expected: expected.length > 0
        ? displayedExpected.map((value) => value.slice(0, 255)).join(", ")
        : "No response content type required",
      actual: actualContentType ?? (actualHeaderValue ? "Invalid or ambiguous Content-Type" : "Missing"),
    }),
    ...(actualContentType ? { actualContentType } : {}),
    expectedContentTypes: displayedExpected.map((value) => value.slice(0, 255)),
    diagnostics,
  };
}
