import { addDiagnostic, addFinding } from "./comparisonContext";
import { COMPATIBILITY_RULES } from "./constants";
import {
  appendJsonPointer,
  encodeJsonPointer,
  findMatchingMediaTypes,
  findMatchingResponseStatus,
  getRecord,
  resolveDocumentReference,
  stableSerialize,
  type RecordValue,
} from "./documentUtils";
import { compareSchemas } from "./schemaComparison";
import type { ComparisonContext, HttpMethod } from "./types";

function resolveResponse(
  candidate: unknown,
  context: ComparisonContext,
  document: ComparisonContext["oldDocument"] | ComparisonContext["newDocument"],
  path: string,
  method: HttpMethod,
  statusCode: string,
  sourcePointer: string,
): { value: RecordValue; pointer?: string } | undefined {
  const result = resolveDocumentReference(candidate, document, sourcePointer);
  if (result.kind !== "resolved") {
    addDiagnostic(context, {
      code:
        result.kind === "external"
          ? "EXTERNAL_REFERENCE"
          : result.kind === "cycle"
            ? "REFERENCE_CYCLE"
            : "UNRESOLVED_REFERENCE",
      path,
      method,
      location: "response",
      responseStatusCode: statusCode,
      message:
        result.kind === "external"
          ? `External response reference '${result.reference}' cannot be compared locally.`
          : result.kind === "cycle"
            ? `Response reference cycle at '${result.reference}' could not be resolved.`
            : `Response reference '${result.reference}' could not be resolved.`,
    });
    return undefined;
  }

  if (result.hasSiblings) {
    addDiagnostic(context, {
      code: "UNANALYZED_RESPONSE_CHANGE",
      path,
      method,
      location: "response",
      responseStatusCode: statusCode,
      message: "Response reference siblings are not analyzed.",
    });
    return undefined;
  }
  return {
    value: result.value,
    ...(result.pointer !== undefined ? { pointer: result.pointer } : {}),
  };
}

function compareResponseContent(
  oldResponse: { value: RecordValue; pointer?: string },
  newResponse: { value: RecordValue; pointer?: string },
  context: ComparisonContext,
  path: string,
  method: HttpMethod,
  statusCode: string,
): void {
  const oldContent = getRecord(oldResponse.value.content);
  const newContent = getRecord(newResponse.value.content);

  if (oldResponse.value.content !== undefined && !oldContent) {
    addDiagnostic(context, {
      code: "UNANALYZED_RESPONSE_CHANGE",
      path,
      method,
      location: "response",
      responseStatusCode: statusCode,
      message: "The previous response content is malformed.",
    });
  }
  if (newResponse.value.content !== undefined && !newContent) {
    addDiagnostic(context, {
      code: "UNANALYZED_RESPONSE_CHANGE",
      path,
      method,
      location: "response",
      responseStatusCode: statusCode,
      message: "The updated response content is malformed.",
    });
  }

  if (oldContent) {
    for (const oldMediaType of Object.keys(oldContent).sort()) {
      const newMediaTypes = newContent
        ? findMatchingMediaTypes(oldMediaType, newContent, "response")
        : [];
      if (newMediaTypes.length === 0 || !newContent) {
        const oldMediaPointer = appendJsonPointer(
          oldResponse.pointer,
          "content",
          oldMediaType,
        );
        addFinding(context, {
          code: COMPATIBILITY_RULES.RESPONSE_MEDIA_TYPE_REMOVED,
          path,
          method,
          location: "response",
          responseStatusCode: statusCode,
          mediaType: oldMediaType,
          oldValue: oldMediaType,
          newValue: null,
          ...(oldMediaPointer
            ? {
                sourceLocation: {
                  oldJsonPointer: oldMediaPointer,
                },
              }
            : {}),
          description: `Response media type '${oldMediaType}' was removed for status '${statusCode}'.`,
        });
        continue;
      }

      const oldMedia = getRecord(oldContent[oldMediaType]);
      for (const newMediaType of newMediaTypes) {
        const newMedia = getRecord(newContent[newMediaType]);
        const oldSchema = oldMedia?.schema;
        const newSchema = newMedia?.schema;
        if (oldSchema !== undefined && newSchema !== undefined) {
          compareSchemas(oldSchema, newSchema, context, {
            path,
            method,
            direction: "response",
            location: "response",
            responseStatusCode: statusCode,
            mediaType: newMediaType,
            oldSourcePointer: appendJsonPointer(
              oldResponse.pointer,
              "content",
              oldMediaType,
              "schema",
            ),
            newSourcePointer: appendJsonPointer(
              newResponse.pointer,
              "content",
              newMediaType,
              "schema",
            ),
          });
        } else if (oldSchema !== newSchema) {
          addDiagnostic(context, {
            code: "RESPONSE_SCHEMA_UNAVAILABLE",
            path,
            method,
            location: "response",
            responseStatusCode: statusCode,
            mediaType: newMediaType,
            message: `The response schema for '${newMediaType}' was added or removed.`,
          });
        }
      }
    }
  }

  const oldHeaders = getRecord(oldResponse.value.headers);
  const newHeaders = getRecord(newResponse.value.headers);
  if (stableSerialize(oldHeaders ?? {}) !== stableSerialize(newHeaders ?? {})) {
    addDiagnostic(context, {
      code: "UNANALYZED_RESPONSE_CHANGE",
      path,
      method,
      location: "response",
      responseStatusCode: statusCode,
      message: "Response header changes are not analyzed.",
    });
  }
}

export function compareResponses(
  context: ComparisonContext,
  path: string,
  method: HttpMethod,
  oldOperation: RecordValue,
  newOperation: RecordValue,
): void {
  const operationPointer = encodeJsonPointer(["paths", path, method]);
  const oldResponses = getRecord(oldOperation.responses);
  const newResponses = getRecord(newOperation.responses);

  if (!oldResponses) {
    if (oldOperation.responses !== undefined) {
      addDiagnostic(context, {
        code: "UNANALYZED_RESPONSE_CHANGE",
        path,
        method,
        location: "response",
        message: "The previous responses value is malformed.",
      });
    }
    return;
  }
  if (!newResponses) {
    addDiagnostic(context, {
      code: "UNANALYZED_RESPONSE_CHANGE",
      path,
      method,
      location: "response",
      message: "The updated responses value is missing or malformed.",
    });
    return;
  }

  for (const oldStatusCode of Object.keys(oldResponses).sort()) {
    const newStatusCode = findMatchingResponseStatus(oldStatusCode, newResponses);
    if (!newStatusCode) {
      addFinding(context, {
        code: COMPATIBILITY_RULES.RESPONSE_REMOVED,
        path,
        method,
        location: "response",
        responseStatusCode: oldStatusCode,
        oldValue: oldStatusCode,
        newValue: null,
        sourceLocation: {
          oldJsonPointer: appendJsonPointer(
            operationPointer,
            "responses",
            oldStatusCode,
          ),
        },
        description: `Response status '${oldStatusCode}' was removed.`,
      });
      continue;
    }

    const oldResponse = resolveResponse(
      oldResponses[oldStatusCode],
      context,
      context.oldDocument,
      path,
      method,
      oldStatusCode,
      appendJsonPointer(operationPointer, "responses", oldStatusCode),
    );
    const newResponse = resolveResponse(
      newResponses[newStatusCode],
      context,
      context.newDocument,
      path,
      method,
      oldStatusCode,
      appendJsonPointer(operationPointer, "responses", newStatusCode),
    );
    if (!oldResponse || !newResponse) continue;

    compareResponseContent(oldResponse, newResponse, context, path, method, oldStatusCode);
  }
}
