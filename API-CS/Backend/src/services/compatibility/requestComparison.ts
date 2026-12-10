import { addDiagnostic, addFinding } from "./comparisonContext";
import { COMPATIBILITY_RULES } from "./constants";
import {
  findMatchingMediaTypes,
  getRecord,
  resolveDocumentReference,
  type RecordValue,
} from "./documentUtils";
import { compareSchemas } from "./schemaComparison";
import type { ComparisonContext, HttpMethod } from "./types";

interface ResolvedParameter {
  value: RecordValue;
  name: string;
  location: string;
}

function referenceError(
  context: ComparisonContext,
  result: ReturnType<typeof resolveDocumentReference>,
  path: string,
  method: HttpMethod,
  location: "request-parameter" | "request-body",
): void {
  if (result.kind === "resolved") return;
  addDiagnostic(context, {
    code:
      result.kind === "external"
        ? "EXTERNAL_REFERENCE"
        : result.kind === "cycle"
          ? "REFERENCE_CYCLE"
          : "UNRESOLVED_REFERENCE",
    path,
    method,
    location,
    message:
      result.kind === "external"
        ? `External request reference '${result.reference}' cannot be compared locally.`
        : result.kind === "cycle"
          ? `Request reference cycle at '${result.reference}' could not be resolved.`
          : `Request reference '${result.reference}' could not be resolved.`,
  });
}

function resolveParameterList(
  source: unknown,
  document: ComparisonContext["oldDocument"] | ComparisonContext["newDocument"],
  context: ComparisonContext,
  path: string,
  method: HttpMethod,
): Map<string, ResolvedParameter> {
  const resolvedParameters = new Map<string, ResolvedParameter>();
  if (source === undefined) return resolvedParameters;
  if (!Array.isArray(source)) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "request-parameter",
      message: "The operation parameters value is not an array.",
    });
    return resolvedParameters;
  }

  for (const candidate of source) {
    const result = resolveDocumentReference(candidate, document);
    if (result.kind !== "resolved") {
      referenceError(context, result, path, method, "request-parameter");
      continue;
    }
    if (result.hasSiblings) {
      addDiagnostic(context, {
        code: "UNANALYZED_REQUEST_CHANGE",
        path,
        method,
        location: "request-parameter",
        message: "Parameter reference siblings are not analyzed.",
      });
      continue;
    }

    const { value } = result;
    const name = value.name;
    const location = value.in;
    if (typeof name !== "string" || typeof location !== "string") {
      addDiagnostic(context, {
        code: "UNANALYZED_REQUEST_CHANGE",
        path,
        method,
        location: "request-parameter",
        message: "A request parameter without a valid name and location cannot be compared.",
      });
      continue;
    }

    const normalizedName = location.toLowerCase() === "header" ? name.toLowerCase() : name;
    const key = `${location.toLowerCase()}\u0000${normalizedName}`;
    resolvedParameters.set(key, { value, name, location: location.toLowerCase() });
  }
  return resolvedParameters;
}

function effectiveParameters(
  pathItem: RecordValue,
  operation: RecordValue,
  document: ComparisonContext["oldDocument"] | ComparisonContext["newDocument"],
  context: ComparisonContext,
  path: string,
  method: HttpMethod,
): Map<string, ResolvedParameter> {
  const parameters = resolveParameterList(pathItem.parameters, document, context, path, method);
  for (const [key, parameter] of resolveParameterList(
    operation.parameters,
    document,
    context,
    path,
    method,
  )) {
    parameters.set(key, parameter);
  }
  return parameters;
}

function isRequired(parameter: ResolvedParameter): boolean {
  return parameter.location === "path" || parameter.value.required === true;
}

function compareParameterDetails(
  oldParameter: ResolvedParameter,
  newParameter: ResolvedParameter,
  context: ComparisonContext,
  path: string,
  method: HttpMethod,
): void {
  const oldSchema = oldParameter.value.schema;
  const newSchema = newParameter.value.schema;
  if (oldSchema !== undefined && newSchema !== undefined) {
    compareSchemas(oldSchema, newSchema, context, {
      path,
      method,
      direction: "request",
      location: "request-parameter",
    });
  } else if (oldSchema !== newSchema) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "request-parameter",
      message: `The schema for parameter '${newParameter.name}' was added or removed.`,
    });
  }

  if (oldParameter.value.content !== undefined || newParameter.value.content !== undefined) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "request-parameter",
      message: `Content-based parameter '${newParameter.name}' is not fully analyzed.`,
    });
  }

  for (const key of ["style", "explode", "allowReserved", "allowEmptyValue"] as const) {
    if (oldParameter.value[key] !== newParameter.value[key]) {
      addDiagnostic(context, {
        code: "UNANALYZED_REQUEST_CHANGE",
        path,
        method,
        location: "request-parameter",
        keyword: key,
        message: `Parameter serialization setting '${key}' changed.`,
      });
    }
  }
}

function resolveRequestBody(
  requestBody: unknown,
  document: ComparisonContext["oldDocument"] | ComparisonContext["newDocument"],
  context: ComparisonContext,
  path: string,
  method: HttpMethod,
): RecordValue | undefined {
  if (requestBody === undefined) return undefined;
  const result = resolveDocumentReference(requestBody, document);
  if (result.kind !== "resolved") {
    referenceError(context, result, path, method, "request-body");
    return undefined;
  }
  if (result.hasSiblings) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "request-body",
      message: "Request body reference siblings are not analyzed.",
    });
    return undefined;
  }
  return result.value;
}

function compareRequestBodyContent(
  oldBody: RecordValue,
  newBody: RecordValue,
  context: ComparisonContext,
  path: string,
  method: HttpMethod,
): void {
  const oldContent = getRecord(oldBody.content);
  const newContent = getRecord(newBody.content);
  if (!oldContent && oldBody.content !== undefined) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "request-body",
      message: "The previous request body content is malformed.",
    });
  }
  if (!newContent && newBody.content !== undefined) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "request-body",
      message: "The updated request body content is malformed.",
    });
  }
  if (!oldContent) return;

  for (const oldMediaType of Object.keys(oldContent).sort()) {
    const matchedMediaTypes = newContent
      ? findMatchingMediaTypes(oldMediaType, newContent, "request")
      : [];
    if (matchedMediaTypes.length === 0 || !newContent) {
      addDiagnostic(context, {
        code: "UNANALYZED_REQUEST_CHANGE",
        path,
        method,
        location: "request-body",
        mediaType: oldMediaType,
        message: `Request media type '${oldMediaType}' was removed or has no compatible replacement.`,
      });
      continue;
    }

    const oldMedia = getRecord(oldContent[oldMediaType]);
    for (const matchedMediaType of matchedMediaTypes) {
      const newMedia = getRecord(newContent[matchedMediaType]);
      const oldSchema = oldMedia?.schema;
      const newSchema = newMedia?.schema;
      if (oldSchema !== undefined && newSchema !== undefined) {
        compareSchemas(oldSchema, newSchema, context, {
          path,
          method,
          direction: "request",
          location: "request-body",
          mediaType: oldMediaType,
        });
      } else if (oldSchema !== newSchema) {
        addDiagnostic(context, {
          code: "UNANALYZED_REQUEST_CHANGE",
          path,
          method,
          location: "request-body",
          mediaType: oldMediaType,
          message: `The request schema for '${oldMediaType}' was added or removed.`,
        });
      }
    }
  }
}

export function compareRequests(
  context: ComparisonContext,
  path: string,
  method: HttpMethod,
  oldPathItem: RecordValue,
  newPathItem: RecordValue,
  oldOperation: RecordValue,
  newOperation: RecordValue,
): void {
  const oldParameters = effectiveParameters(
    oldPathItem,
    oldOperation,
    context.oldDocument,
    context,
    path,
    method,
  );
  const newParameters = effectiveParameters(
    newPathItem,
    newOperation,
    context.newDocument,
    context,
    path,
    method,
  );

  for (const [key, newParameter] of newParameters) {
    const oldParameter = oldParameters.get(key);
    if (!oldParameter) {
      if (isRequired(newParameter)) {
        addFinding(context, {
          code: COMPATIBILITY_RULES.REQUIRED_PARAMETER_ADDED,
          path,
          method,
          location: "request-parameter",
          parameterName: newParameter.name,
          parameterIn: newParameter.location,
          oldValue: null,
          newValue: true,
          description: `Required ${newParameter.location} parameter '${newParameter.name}' was added.`,
        });
      }
      continue;
    }

    if (!isRequired(oldParameter) && isRequired(newParameter)) {
      addFinding(context, {
        code: COMPATIBILITY_RULES.REQUEST_PARAMETER_REQUIRED,
        path,
        method,
        location: "request-parameter",
        parameterName: newParameter.name,
        parameterIn: newParameter.location,
        oldValue: false,
        newValue: true,
        description: `Request parameter '${newParameter.name}' in '${newParameter.location}' became required.`,
      });
    }
    compareParameterDetails(oldParameter, newParameter, context, path, method);
  }

  for (const [key, oldParameter] of oldParameters) {
    if (newParameters.has(key)) continue;
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "request-parameter",
      message: `Existing request parameter '${oldParameter.name}' in '${oldParameter.location}' was removed.`,
    });
  }

  const oldBody = resolveRequestBody(
    oldOperation.requestBody,
    context.oldDocument,
    context,
    path,
    method,
  );
  const newBody = resolveRequestBody(
    newOperation.requestBody,
    context.newDocument,
    context,
    path,
    method,
  );

  const oldBodyExists = oldOperation.requestBody !== undefined;
  const newBodyExists = newOperation.requestBody !== undefined;
  const oldBodyRequired = oldBody?.required === true;
  const newBodyRequired = newBody?.required === true;
  if (newBodyRequired && (!oldBodyExists || !oldBodyRequired)) {
    addFinding(context, {
      code: COMPATIBILITY_RULES.REQUEST_BODY_REQUIRED,
      path,
      method,
      location: "request-body",
      oldValue: oldBodyRequired,
      newValue: true,
      description: "The request body is now required.",
    });
  }

  if (oldBodyExists && !newBodyExists) {
    addDiagnostic(context, {
      code: "UNANALYZED_REQUEST_CHANGE",
      path,
      method,
      location: "request-body",
      message: "The existing request body was removed; body removal is not covered by a compatibility rule.",
    });
  } else if (oldBody && newBody) {
    compareRequestBodyContent(oldBody, newBody, context, path, method);
  }
}
