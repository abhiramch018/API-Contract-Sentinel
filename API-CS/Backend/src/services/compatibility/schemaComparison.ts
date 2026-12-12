import { addDiagnostic, addFinding } from "./comparisonContext";
import { COMPATIBILITY_RULES } from "./constants";
import {
  appendJsonPointer,
  getRecord,
  resolveDocumentReference,
  type RecordValue,
} from "./documentUtils";
import type { ComparisonContext, HttpMethod } from "./types";

const unsupportedSchemaKeywords = [
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
  "then",
  "else",
  "enum",
  "const",
  "format",
  "multipleOf",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "minLength",
  "maxLength",
  "pattern",
  "minItems",
  "maxItems",
  "uniqueItems",
  "minProperties",
  "maxProperties",
  "additionalProperties",
  "patternProperties",
  "propertyNames",
  "dependentRequired",
  "dependentSchemas",
  "contains",
  "prefixItems",
  "unevaluatedItems",
  "unevaluatedProperties",
  "contentSchema",
  "discriminator",
  "readOnly",
  "writeOnly",
  "$dynamicRef",
  "$recursiveRef",
  "$anchor",
  "$dynamicAnchor",
] as const;

const comparisonBlockingKeywords = [
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
  "then",
  "else",
  "dependentSchemas",
  "patternProperties",
  "additionalProperties",
  "unevaluatedProperties",
  "unevaluatedItems",
  "prefixItems",
  "contains",
  "discriminator",
] as const;

const MAX_SCHEMA_COMPARISON_DEPTH = 128;

export interface SchemaComparisonOptions {
  path: string;
  method: HttpMethod;
  direction: "request" | "response";
  location: "request-parameter" | "request-body" | "response";
  propertyPath?: string;
  responseStatusCode?: string;
  mediaType?: string;
  oldSourcePointer?: string;
  newSourcePointer?: string;
}

interface TraversalState {
  readonly activePairs: WeakMap<object, WeakSet<object>>;
}

function childPropertyPath(parent: string | undefined, propertyName: string): string {
  const child = /^[A-Za-z_$][\w$]*$/.test(propertyName)
    ? propertyName
    : `[${JSON.stringify(propertyName)}]`;
  if (!parent) return child;
  return child.startsWith("[") ? `${parent}${child}` : `${parent}.${child}`;
}

function addUnsupportedConstructDiagnostics(
  schema: RecordValue,
  context: ComparisonContext,
  options: SchemaComparisonOptions,
): void {
  for (const keyword of unsupportedSchemaKeywords) {
    if (!Object.hasOwn(schema, keyword)) continue;
    addDiagnostic(context, {
      code: "UNSUPPORTED_SCHEMA_CONSTRUCT",
      path: options.path,
      method: options.method,
      location: options.direction === "request" ? options.location : "response",
      ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
      keyword,
      message: `Schema keyword '${keyword}' is not fully analyzed by the compatibility engine.`,
    });
  }
}

function resolveSchema(
  schema: unknown,
  document: ComparisonContext["oldDocument"] | ComparisonContext["newDocument"],
  context: ComparisonContext,
  options: SchemaComparisonOptions,
): RecordValue | undefined {
  if (!getRecord(schema)) {
    addDiagnostic(context, {
      code: "MALFORMED_SCHEMA",
      path: options.path,
      method: options.method,
      location: options.direction === "request" ? options.location : "response",
      ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
      message: "Expected a schema object.",
    });
    return undefined;
  }

  const result = resolveDocumentReference(schema, document);
  if (result.kind !== "resolved") {
    const code =
      result.kind === "external"
        ? "EXTERNAL_REFERENCE"
        : result.kind === "cycle"
          ? "REFERENCE_CYCLE"
          : "UNRESOLVED_REFERENCE";
    addDiagnostic(context, {
      code,
      path: options.path,
      method: options.method,
      location: options.direction === "request" ? options.location : "response",
      ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
      message:
        result.kind === "external"
          ? `External schema reference '${result.reference}' cannot be compared locally.`
          : result.kind === "cycle"
            ? `Schema reference cycle at '${result.reference}' could not be resolved.`
            : `Schema reference '${result.reference}' could not be resolved.`,
    });
    return undefined;
  }

  if (result.hasSiblings) {
    addDiagnostic(context, {
      code: "UNSUPPORTED_SCHEMA_CONSTRUCT",
      path: options.path,
      method: options.method,
      location: options.direction === "request" ? options.location : "response",
      ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
      keyword: "$ref",
      message: "Schema keywords alongside $ref are not analyzed.",
    });
    return undefined;
  }
  return result.value;
}

function readTypes(
  schema: RecordValue,
  context: ComparisonContext,
  options: SchemaComparisonOptions,
): Set<string> | undefined {
  const rawType = schema.type;
  if (rawType === undefined) return undefined;

  const types = typeof rawType === "string"
    ? [rawType]
    : Array.isArray(rawType) && rawType.every((value): value is string => typeof value === "string")
      ? rawType
      : undefined;

  if (!types) {
    addDiagnostic(context, {
      code: "MALFORMED_SCHEMA",
      path: options.path,
      method: options.method,
      location: options.direction === "request" ? options.location : "response",
      ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
      message: "Schema type must be a string or an array of strings.",
    });
    return undefined;
  }

  const normalized = new Set(types);
  if (schema.nullable === true) normalized.add("null");
  return normalized;
}

function typeLabel(types: Set<string> | undefined): string | undefined {
  if (!types) return undefined;
  return [...types].sort().join(" | ");
}

function responseTypeIsCompatible(oldTypes: Set<string>, newTypes: Set<string>): boolean {
  // The new output must fit the old consumer contract; integer output fits a prior number contract.
  for (const newType of newTypes) {
    if (oldTypes.has(newType)) continue;
    if (newType === "integer" && oldTypes.has("number")) continue;
    return false;
  }
  return true;
}

function markPairActive(
  oldSchema: RecordValue,
  newSchema: RecordValue,
  state: TraversalState,
): boolean {
  const pairedSchemas = state.activePairs.get(oldSchema);
  if (pairedSchemas?.has(newSchema)) return true;

  if (pairedSchemas) {
    pairedSchemas.add(newSchema);
  } else {
    state.activePairs.set(oldSchema, new WeakSet([newSchema]));
  }
  return false;
}

function unmarkPairActive(
  oldSchema: RecordValue,
  newSchema: RecordValue,
  state: TraversalState,
): void {
  state.activePairs.get(oldSchema)?.delete(newSchema);
}

function addSchemaComparisonDiagnostic(
  context: ComparisonContext,
  options: SchemaComparisonOptions,
  message: string,
  keyword: string,
): void {
  addDiagnostic(context, {
    code: options.direction === "request" ? "UNANALYZED_REQUEST_CHANGE" : "UNANALYZED_RESPONSE_CHANGE",
    path: options.path,
    method: options.method,
    location: options.direction === "request" ? options.location : "response",
    ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
    keyword,
    message,
  });
}

function compareSchemaPair(
  oldInput: unknown,
  newInput: unknown,
  context: ComparisonContext,
  options: SchemaComparisonOptions,
  state: TraversalState,
  depth = 0,
): void {
  if (depth > MAX_SCHEMA_COMPARISON_DEPTH) {
    addSchemaComparisonDiagnostic(
      context,
      options,
      `Schema comparison stopped after exceeding the maximum nesting depth of ${MAX_SCHEMA_COMPARISON_DEPTH}.`,
      "maximumDepth",
    );
    return;
  }

  const oldResolution = resolveDocumentReference(
    oldInput,
    context.oldDocument,
    options.oldSourcePointer,
  );
  const newResolution = resolveDocumentReference(
    newInput,
    context.newDocument,
    options.newSourcePointer,
  );
  const oldSchemaPointer = oldResolution.kind === "resolved" ? oldResolution.pointer : undefined;
  const newSchemaPointer = newResolution.kind === "resolved" ? newResolution.pointer : undefined;
  const oldSchema = resolveSchema(oldInput, context.oldDocument, context, options);
  const newSchema = resolveSchema(newInput, context.newDocument, context, options);
  if (!oldSchema || !newSchema) return;
  if (markPairActive(oldSchema, newSchema, state)) return;

  addUnsupportedConstructDiagnostics(oldSchema, context, options);
  addUnsupportedConstructDiagnostics(newSchema, context, options);

  const blockingKeyword = comparisonBlockingKeywords.find(
    (keyword) => Object.hasOwn(oldSchema, keyword) || Object.hasOwn(newSchema, keyword),
  );
  const directionSpecificKeyword =
    options.direction === "request"
      ? oldSchema.readOnly === true || newSchema.readOnly === true
        ? "readOnly"
        : undefined
      : oldSchema.writeOnly === true || newSchema.writeOnly === true
        ? "writeOnly"
        : undefined;
  if (blockingKeyword || directionSpecificKeyword) {
    unmarkPairActive(oldSchema, newSchema, state);
    return;
  }

  const oldTypes = readTypes(oldSchema, context, options);
  const newTypes = readTypes(newSchema, context, options);

  if (options.direction === "response" && oldTypes && newTypes) {
    if (!responseTypeIsCompatible(oldTypes, newTypes)) {
      const propertyPath = options.propertyPath || "$";
      addFinding(context, {
        code: COMPATIBILITY_RULES.RESPONSE_PROPERTY_TYPE_CHANGED,
        path: options.path,
        method: options.method,
        location: "response",
        responseStatusCode: options.responseStatusCode,
        mediaType: options.mediaType,
        propertyPath,
        oldValue: typeLabel(oldTypes),
        newValue: typeLabel(newTypes),
        ...((oldSchemaPointer || newSchemaPointer)
          ? {
              sourceLocation: {
                ...(oldSchemaPointer ? { oldJsonPointer: oldSchemaPointer } : {}),
                ...(newSchemaPointer ? { newJsonPointer: newSchemaPointer } : {}),
              },
            }
          : {}),
        description: `Response property '${propertyPath}' changed from '${typeLabel(oldTypes)}' to '${typeLabel(newTypes)}'.`,
      });
      unmarkPairActive(oldSchema, newSchema, state);
      return;
    }
  } else if (options.direction === "request" && (oldTypes || newTypes)) {
    if (
      !oldTypes ||
      !newTypes ||
      !responseTypeIsCompatible(oldTypes, newTypes) ||
      !responseTypeIsCompatible(newTypes, oldTypes)
    ) {
      addSchemaComparisonDiagnostic(
        context,
        options,
        "Request schema types changed; request type compatibility is not fully analyzed.",
        "type",
      );
    }
  } else if (oldTypes && !newTypes) {
    addSchemaComparisonDiagnostic(
      context,
      options,
      "The updated schema no longer declares a type; the resulting compatibility is ambiguous.",
      "type",
    );
  }

  const oldProperties = getRecord(oldSchema.properties);
  const newProperties = getRecord(newSchema.properties);
  if (oldSchema.properties !== undefined && !oldProperties) {
    addDiagnostic(context, {
      code: "MALFORMED_SCHEMA",
      path: options.path,
      method: options.method,
      location: options.direction === "request" ? options.location : "response",
      ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
      message: "Schema properties must be an object.",
    });
  }
  if (newSchema.properties !== undefined && !newProperties) {
    addDiagnostic(context, {
      code: "MALFORMED_SCHEMA",
      path: options.path,
      method: options.method,
      location: options.direction === "request" ? options.location : "response",
      ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
      message: "Schema properties must be an object.",
    });
  }

  if (options.direction === "request") {
    const oldRequired = getRequestRequiredProperties(
      oldSchema,
      oldProperties,
      context.oldDocument,
      context,
      options,
    );
    const newRequired = getRequestRequiredProperties(
      newSchema,
      newProperties,
      context.newDocument,
      context,
      options,
    );

    for (const propertyName of newRequired) {
      if (oldRequired.has(propertyName)) continue;
      const newPropertySchema = getRecord(newProperties?.[propertyName]);
      if (newPropertySchema?.readOnly === true) continue;
      const propertyPath = childPropertyPath(options.propertyPath, propertyName);
      const existedBefore = oldProperties !== undefined && Object.hasOwn(oldProperties, propertyName);
      const newPropertyPointer = appendJsonPointer(
        newSchemaPointer,
        "properties",
        propertyName,
      );
      addFinding(context, {
        code: COMPATIBILITY_RULES.REQUIRED_REQUEST_PROPERTY_ADDED,
        path: options.path,
        method: options.method,
        location: options.location,
        propertyPath,
        mediaType: options.mediaType,
        oldValue: existedBefore ? false : null,
        newValue: true,
        ...(newPropertyPointer
          ? {
              sourceLocation: {
                newJsonPointer: newPropertyPointer,
              },
            }
          : {}),
        description: existedBefore
          ? `Request property '${propertyPath}' became required.`
          : `New request property '${propertyPath}' was added as required.`,
      });
    }

    if (oldProperties) {
      const nextProperties = newProperties ?? {};
      for (const propertyName of Object.keys(oldProperties)) {
        if (Object.hasOwn(nextProperties, propertyName)) continue;
        const propertyPath = childPropertyPath(options.propertyPath, propertyName);
        addDiagnostic(context, {
          code: "UNANALYZED_REQUEST_CHANGE",
          path: options.path,
          method: options.method,
          location: options.location,
          propertyPath,
          message: `Request property '${propertyPath}' was removed; request property removal is not analyzed.`,
        });
      }
    }
  } else if (oldProperties) {
    const oldRequired = readRequiredProperties(oldSchema, context, options);
    const newRequired = readRequiredProperties(newSchema, context, options);
    for (const propertyName of oldRequired) {
      if (newRequired.has(propertyName)) continue;
      const propertyPath = childPropertyPath(options.propertyPath, propertyName);
      addDiagnostic(context, {
        code: "UNANALYZED_RESPONSE_CHANGE",
        path: options.path,
        method: options.method,
        location: "response",
        propertyPath,
        responseStatusCode: options.responseStatusCode,
        mediaType: options.mediaType,
        keyword: "required",
        message: `Response property '${propertyPath}' is no longer guaranteed to be present.`,
      });
    }

    const nextProperties = newProperties ?? {};
    for (const propertyName of Object.keys(oldProperties)) {
      if (Object.hasOwn(nextProperties, propertyName)) continue;
      const propertyPath = childPropertyPath(options.propertyPath, propertyName);
      const oldPropertyPointer = appendJsonPointer(
        oldSchemaPointer,
        "properties",
        propertyName,
      );
      const oldPropertyResolution = resolveDocumentReference(
        oldProperties[propertyName],
        context.oldDocument,
        oldPropertyPointer,
      );
      const oldPropertySchema = resolveSchema(
        oldProperties[propertyName],
        context.oldDocument,
        context,
        { ...options, propertyPath },
      );
      if (oldPropertySchema?.writeOnly === true) continue;
      const oldPropertyTypes = oldPropertySchema
        ? readTypes(oldPropertySchema, context, { ...options, propertyPath })
        : undefined;
      addFinding(context, {
        code: COMPATIBILITY_RULES.RESPONSE_PROPERTY_REMOVED,
        path: options.path,
        method: options.method,
        location: "response",
        responseStatusCode: options.responseStatusCode,
        mediaType: options.mediaType,
        propertyPath,
        ...(typeLabel(oldPropertyTypes) ? { oldValue: typeLabel(oldPropertyTypes) } : {}),
        newValue: null,
        ...(oldPropertyResolution.kind === "resolved" && oldPropertyResolution.pointer
          ? {
              sourceLocation: {
                oldJsonPointer: oldPropertyResolution.pointer,
              },
            }
          : {}),
        description: `Response property '${propertyPath}' was removed.`,
      });
    }
  }

  const oldPropertiesForTraversal = oldProperties ?? {};
  const newPropertiesForTraversal = newProperties ?? {};
  const commonPropertyNames = Object.keys(oldPropertiesForTraversal)
    .filter((name) => Object.hasOwn(newPropertiesForTraversal, name))
    .sort();
  for (const propertyName of commonPropertyNames) {
    const propertyPath = childPropertyPath(options.propertyPath, propertyName);
    compareSchemaPair(
      oldPropertiesForTraversal[propertyName],
      newPropertiesForTraversal[propertyName],
      context,
      {
        ...options,
        propertyPath,
        oldSourcePointer: appendJsonPointer(oldSchemaPointer, "properties", propertyName),
        newSourcePointer: appendJsonPointer(newSchemaPointer, "properties", propertyName),
      },
      state,
      depth + 1,
    );
  }

  const oldItems = oldSchema.items;
  const newItems = newSchema.items;
  if (oldItems !== undefined && newItems !== undefined) {
    const propertyPath = `${options.propertyPath || "$"}[]`;
    compareSchemaPair(
      oldItems,
      newItems,
      context,
      {
        ...options,
        propertyPath,
        oldSourcePointer: appendJsonPointer(oldSchemaPointer, "items"),
        newSourcePointer: appendJsonPointer(newSchemaPointer, "items"),
      },
      state,
      depth + 1,
    );
  } else if (oldItems !== undefined || newItems !== undefined) {
    addSchemaComparisonDiagnostic(
      context,
      options,
      "Array item schema was added or removed; item compatibility is ambiguous.",
      "items",
    );
  }
  unmarkPairActive(oldSchema, newSchema, state);
}

function readRequiredProperties(
  schema: RecordValue,
  context: ComparisonContext,
  options: SchemaComparisonOptions,
): Set<string> {
  if (schema.required === undefined) return new Set();
  if (!Array.isArray(schema.required) || !schema.required.every((value) => typeof value === "string")) {
    addDiagnostic(context, {
      code: "MALFORMED_SCHEMA",
      path: options.path,
      method: options.method,
      location: options.direction === "request" ? options.location : "response",
      ...(options.propertyPath ? { propertyPath: options.propertyPath } : {}),
      message: "Schema required must be an array of property names.",
    });
    return new Set();
  }
  return new Set(schema.required);
}

function getRequestRequiredProperties(
  schema: RecordValue,
  properties: RecordValue | undefined,
  document: ComparisonContext["oldDocument"] | ComparisonContext["newDocument"],
  context: ComparisonContext,
  options: SchemaComparisonOptions,
): Set<string> {
  const requiredProperties = readRequiredProperties(schema, context, options);
  for (const propertyName of requiredProperties) {
    const propertySchema = properties?.[propertyName];
    if (propertySchema === undefined) continue;
    const resolved = resolveSchema(propertySchema, document, context, {
      ...options,
      propertyPath: childPropertyPath(options.propertyPath, propertyName),
    });
    if (resolved?.readOnly === true) requiredProperties.delete(propertyName);
  }
  return requiredProperties;
}

export function compareSchemas(
  oldSchema: unknown,
  newSchema: unknown,
  context: ComparisonContext,
  options: SchemaComparisonOptions,
): void {
  const state: TraversalState = { activePairs: new WeakMap() };
  compareSchemaPair(oldSchema, newSchema, context, options, state);
}
