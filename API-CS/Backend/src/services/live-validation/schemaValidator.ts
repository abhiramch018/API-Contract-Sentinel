import { isDeepStrictEqual } from "node:util";
import type { OpenApiDocument } from "../compatibility/types";

export interface SchemaValidationIssue {
  path: string;
  code: string;
  message: string;
  expected?: string;
  actual?: string;
}

export interface SchemaValidationDiagnostic {
  path: string;
  code: string;
  message: string;
}

export interface SchemaValidationResult {
  issues: SchemaValidationIssue[];
  diagnostics: SchemaValidationDiagnostic[];
}

interface ValidationState {
  nodes: number;
  readonly activePairs: WeakMap<object, WeakSet<object>>;
  readonly issuePaths: Set<string>;
  readonly diagnosticIds: Set<string>;
  issueLimitReached: boolean;
}

const MAX_SCHEMA_DEPTH = 64;
const MAX_SCHEMA_NODES = 5_000;
const MAX_ISSUES = 100;
const MAX_PATTERN_LENGTH = 128;
const MAX_PATTERN_INPUT_LENGTH = 1_024;
const MAX_UNIQUE_ITEMS_TO_CHECK = 10_000;
const supportedTypes = new Set(["null", "object", "array", "integer", "number", "string", "boolean"]);
const knownSchemaKeywords = new Set([
  "$ref",
  "$schema",
  "$id",
  "$anchor",
  "$defs",
  "$comment",
  "title",
  "description",
  "default",
  "examples",
  "example",
  "deprecated",
  "readOnly",
  "writeOnly",
  "xml",
  "externalDocs",
  "discriminator",
  "nullable",
  "type",
  "enum",
  "const",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minLength",
  "maxLength",
  "pattern",
  "minItems",
  "maxItems",
  "uniqueItems",
  "items",
  "minProperties",
  "maxProperties",
  "required",
  "properties",
  "additionalProperties",
  "allOf",
  "anyOf",
  "oneOf",
  "not",
  "if",
  "then",
  "else",
  "patternProperties",
  "propertyNames",
  "dependentRequired",
  "dependentSchemas",
  "dependencies",
  "contains",
  "minContains",
  "maxContains",
  "prefixItems",
  "unevaluatedItems",
  "unevaluatedProperties",
  "format",
  "contentEncoding",
  "contentMediaType",
  "contentSchema",
  "additionalItems",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function propertyPath(parent: string, key: string | number): string {
  return typeof key === "number"
    ? `${parent}[${key}]`
    : `${parent}[${JSON.stringify(key)}]`;
}

function actualType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

function issue(
  result: SchemaValidationResult,
  state: ValidationState,
  path: string,
  code: string,
  message: string,
  expected?: string,
  actual?: string,
): void {
  const identity = `${code}\u0000${path}\u0000${message}`;
  if (state.issuePaths.has(identity)) return;
  if (result.issues.length >= MAX_ISSUES) {
    if (!state.issueLimitReached) {
      state.issueLimitReached = true;
      diagnostic(
        result,
        state,
        "$",
        "TOO_MANY_SCHEMA_ISSUES",
        "Additional schema violations were omitted from the report.",
      );
    }
    return;
  }
  state.issuePaths.add(identity);
  result.issues.push({
    path,
    code,
    message,
    ...(expected !== undefined ? { expected } : {}),
    ...(actual !== undefined ? { actual } : {}),
  });
}

function diagnostic(
  result: SchemaValidationResult,
  state: ValidationState,
  path: string,
  code: string,
  message: string,
): void {
  const identity = `${code}\u0000${path}`;
  if (state.diagnosticIds.has(identity)) return;
  state.diagnosticIds.add(identity);
  result.diagnostics.push({ path, code, message });
}

function pointerTarget(document: OpenApiDocument, reference: string): unknown {
  if (!reference.startsWith("#/")) return undefined;
  let tokens: string[];
  try {
    tokens = reference
      .slice(2)
      .split("/")
      .map((token) => decodeURIComponent(token).replace(/~1/g, "/").replace(/~0/g, "~"));
  } catch {
    return undefined;
  }
  let current: unknown = document;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      if (!/^(0|[1-9]\d*)$/.test(token)) return undefined;
      current = current[Number(token)];
    } else if (isRecord(current) && Object.hasOwn(current, token)) {
      current = current[token];
    } else {
      return undefined;
    }
  }
  return current;
}

function typeMatches(value: unknown, type: string): boolean {
  switch (type) {
    case "null":
      return value === null;
    case "object":
      return isRecord(value);
    case "array":
      return Array.isArray(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    default:
      return false;
  }
}

function isSafePattern(pattern: string): boolean {
  if (
    pattern.length > MAX_PATTERN_LENGTH ||
    pattern.includes("|") ||
    /\(\?/.test(pattern) ||
    /\\[1-9]/.test(pattern) ||
    /\([^)]*[+*{][^)]*\)[+*{]/.test(pattern) ||
    (pattern.match(/[+*?{]/g)?.length ?? 0) > 2
  ) {
    return false;
  }
  return true;
}

function enterPair(
  schema: object,
  value: object,
  state: ValidationState,
): boolean {
  const values = state.activePairs.get(schema);
  if (values?.has(value)) return false;
  if (values) values.add(value);
  else state.activePairs.set(schema, new WeakSet([value]));
  return true;
}

function leavePair(schema: object, value: object, state: ValidationState): void {
  state.activePairs.get(schema)?.delete(value);
}

function validate(
  input: unknown,
  rawSchema: unknown,
  document: OpenApiDocument,
  path: string,
  depth: number,
  result: SchemaValidationResult,
  state: ValidationState,
): void {
  state.nodes += 1;
  if (state.nodes > MAX_SCHEMA_NODES) {
    diagnostic(
      result,
      state,
      path,
      "SCHEMA_EVALUATION_LIMIT",
      "Schema evaluation stopped at its configured complexity limit.",
    );
    return;
  }
  if (depth > MAX_SCHEMA_DEPTH) {
    diagnostic(
      result,
      state,
      path,
      "SCHEMA_DEPTH_LIMIT",
      "Schema evaluation stopped at its maximum nesting depth.",
    );
    return;
  }

  if (rawSchema === true) return;
  if (rawSchema === false) {
    issue(result, state, path, "FALSE_SCHEMA", "The value is rejected by a false schema.");
    return;
  }
  if (!isRecord(rawSchema)) {
    diagnostic(result, state, path, "MALFORMED_SCHEMA", "Expected an object or boolean schema.");
    return;
  }

  const schema = rawSchema;
  if (Object.hasOwn(schema, "$ref")) {
    const reference = schema.$ref;
    if (typeof reference !== "string") {
      diagnostic(result, state, path, "INVALID_REFERENCE", "Schema reference must be a string.");
      return;
    }
    const target = pointerTarget(document, reference);
    if (target === undefined) {
      diagnostic(result, state, path, "UNRESOLVED_REFERENCE", "A local schema reference could not be resolved.");
      return;
    }
    const siblings = Object.fromEntries(
      Object.entries(schema).filter(([key]) => key !== "$ref"),
    );
    validate(input, target, document, path, depth + 1, result, state);
    if (Object.keys(siblings).length > 0) {
      validate(input, siblings, document, path, depth + 1, result, state);
    }
    return;
  }

  const objectValue = isRecord(input) || Array.isArray(input) ? input : undefined;
  if (objectValue && !enterPair(schema, objectValue, state)) {
    diagnostic(
      result,
      state,
      path,
      "SCHEMA_RECURSION_LIMIT",
      "A recursive schema/value cycle was stopped.",
    );
    return;
  }

  const rawType = schema.type;
  if (rawType !== undefined) {
    const types =
      typeof rawType === "string"
        ? [rawType]
        : Array.isArray(rawType) && rawType.every((item) => typeof item === "string")
          ? rawType
          : undefined;
    if (!types) {
      diagnostic(result, state, path, "MALFORMED_SCHEMA", "Schema type must be a string or an array of strings.");
    } else if (types.some((type) => !supportedTypes.has(type))) {
      diagnostic(result, state, path, "UNSUPPORTED_SCHEMA_TYPE", "The schema contains an unsupported type.");
    } else {
      const allowedTypes = new Set(types);
      if (schema.nullable === true) allowedTypes.add("null");
      if (!types.some((type) => typeMatches(input, type)) && !(input === null && allowedTypes.has("null"))) {
        issue(
          result,
          state,
          path,
          "TYPE_MISMATCH",
          "The value has a different type than the schema requires.",
          [...allowedTypes].sort().join(" | "),
          actualType(input),
        );
        if (objectValue) leavePair(schema, objectValue, state);
        return;
      }
    }
  } else if (input === null && schema.nullable !== true && schema.enum === undefined && schema.const === undefined) {
    diagnostic(
      result,
      state,
      path,
      "IMPLICIT_NULL_SCHEMA",
      "A schema without an explicit type may or may not allow null.",
    );
  }

  if (schema.enum !== undefined) {
    if (!Array.isArray(schema.enum)) {
      diagnostic(result, state, path, "MALFORMED_SCHEMA", "Schema enum must be an array.");
    } else if (!schema.enum.some((candidate) => isDeepStrictEqual(candidate, input))) {
      issue(result, state, path, "ENUM_VIOLATION", "The value is not one of the allowed enum values.");
    }
  }
  if (Object.hasOwn(schema, "const") && !isDeepStrictEqual(schema.const, input)) {
    issue(result, state, path, "CONST_VIOLATION", "The value does not equal the required constant.");
  }

  if (typeof input === "number" && Number.isFinite(input)) {
    if (typeof schema.minimum === "number" && input < schema.minimum) {
      issue(result, state, path, "MINIMUM_VIOLATION", "The number is below its minimum.", String(schema.minimum));
    }
    if (typeof schema.maximum === "number" && input > schema.maximum) {
      issue(result, state, path, "MAXIMUM_VIOLATION", "The number is above its maximum.", String(schema.maximum));
    }
    if (typeof schema.exclusiveMinimum === "number" && input <= schema.exclusiveMinimum) {
      issue(result, state, path, "EXCLUSIVE_MINIMUM_VIOLATION", "The number must be greater than its exclusive minimum.");
    } else if (schema.exclusiveMinimum === true && typeof schema.minimum === "number" && input <= schema.minimum) {
      issue(result, state, path, "EXCLUSIVE_MINIMUM_VIOLATION", "The number must be greater than its exclusive minimum.");
    }
    if (typeof schema.exclusiveMaximum === "number" && input >= schema.exclusiveMaximum) {
      issue(result, state, path, "EXCLUSIVE_MAXIMUM_VIOLATION", "The number must be less than its exclusive maximum.");
    } else if (schema.exclusiveMaximum === true && typeof schema.maximum === "number" && input >= schema.maximum) {
      issue(result, state, path, "EXCLUSIVE_MAXIMUM_VIOLATION", "The number must be less than its exclusive maximum.");
    }
    if (typeof schema.multipleOf === "number" && schema.multipleOf > 0) {
      const quotient = input / schema.multipleOf;
      if (Math.abs(quotient - Math.round(quotient)) > 1e-10) {
        issue(result, state, path, "MULTIPLE_OF_VIOLATION", "The number is not a valid multiple.");
      }
    }
  }

  if (typeof input === "string") {
    const length = Array.from(input).length;
    if (typeof schema.minLength === "number" && length < schema.minLength) {
      issue(result, state, path, "MIN_LENGTH_VIOLATION", "The string is shorter than its minimum length.", String(schema.minLength));
    }
    if (typeof schema.maxLength === "number" && length > schema.maxLength) {
      issue(result, state, path, "MAX_LENGTH_VIOLATION", "The string exceeds its maximum length.", String(schema.maxLength));
    }
    if (typeof schema.pattern === "string") {
      if (!isSafePattern(schema.pattern) || length > MAX_PATTERN_INPUT_LENGTH) {
        diagnostic(
          result,
          state,
          path,
          "UNSUPPORTED_PATTERN",
          "The pattern is outside the safe regular-expression subset and was not evaluated.",
        );
      } else {
        try {
          if (!new RegExp(schema.pattern).test(input)) {
            issue(result, state, path, "PATTERN_VIOLATION", "The string does not match the required pattern.");
          }
        } catch {
          diagnostic(result, state, path, "INVALID_PATTERN", "The schema pattern is not a valid regular expression.");
        }
      }
    }
  }

  if (Array.isArray(input)) {
    if (typeof schema.minItems === "number" && input.length < schema.minItems) {
      issue(result, state, path, "MIN_ITEMS_VIOLATION", "The array contains fewer items than required.", String(schema.minItems));
    }
    if (typeof schema.maxItems === "number" && input.length > schema.maxItems) {
      issue(result, state, path, "MAX_ITEMS_VIOLATION", "The array contains more items than allowed.", String(schema.maxItems));
    }
    if (schema.uniqueItems === true) {
      if (input.length > MAX_UNIQUE_ITEMS_TO_CHECK) {
        diagnostic(result, state, path, "UNIQUE_ITEMS_LIMIT", "Unique-item evaluation exceeded its configured item limit.");
      } else if (input.some((item) => item !== null && typeof item === "object")) {
        diagnostic(
          result,
          state,
          path,
          "UNSUPPORTED_UNIQUE_ITEMS",
          "Structural uniqueness for object and array items is not evaluated.",
        );
      } else {
        const values = new Set<string>();
        for (const item of input) {
          const serialized = JSON.stringify(item);
          if (serialized !== undefined && values.has(serialized)) {
            issue(result, state, path, "UNIQUE_ITEMS_VIOLATION", "The array contains duplicate items.");
            break;
          }
          if (serialized !== undefined) values.add(serialized);
        }
      }
    }
    if (schema.items !== undefined) {
      input.forEach((item, index) =>
        validate(item, schema.items, document, propertyPath(path, index), depth + 1, result, state),
      );
    }
  }

  if (isRecord(input)) {
    if (typeof schema.minProperties === "number" && Object.keys(input).length < schema.minProperties) {
      issue(result, state, path, "MIN_PROPERTIES_VIOLATION", "The object has fewer properties than required.");
    }
    if (typeof schema.maxProperties === "number" && Object.keys(input).length > schema.maxProperties) {
      issue(result, state, path, "MAX_PROPERTIES_VIOLATION", "The object has more properties than allowed.");
    }
    const required = schema.required;
    if (required !== undefined) {
      if (!Array.isArray(required) || !required.every((item) => typeof item === "string")) {
        diagnostic(result, state, path, "MALFORMED_SCHEMA", "Schema required must be an array of strings.");
      } else {
        for (const name of required) {
          if (!Object.hasOwn(input, name)) {
            issue(result, state, propertyPath(path, name), "REQUIRED_PROPERTY_MISSING", "A required property is missing.");
          }
        }
      }
    }

    const properties = schema.properties;
    if (properties !== undefined && !isRecord(properties)) {
      diagnostic(result, state, path, "MALFORMED_SCHEMA", "Schema properties must be an object.");
    }
    if (isRecord(properties)) {
      for (const [name, propertySchema] of Object.entries(properties)) {
        if (Object.hasOwn(input, name)) {
          validate(input[name], propertySchema, document, propertyPath(path, name), depth + 1, result, state);
        }
      }
    }

    const additionalProperties = schema.additionalProperties;
    for (const [name, value] of Object.entries(input)) {
      if (isRecord(properties) && Object.hasOwn(properties, name)) continue;
      if (additionalProperties === false) {
        issue(result, state, propertyPath(path, name), "ADDITIONAL_PROPERTY", "An additional property is not allowed.");
      } else if (isRecord(additionalProperties) || typeof additionalProperties === "boolean") {
        validate(value, additionalProperties, document, propertyPath(path, name), depth + 1, result, state);
      }
    }
  }

  const allOf = schema.allOf;
  if (allOf !== undefined) {
    if (!Array.isArray(allOf)) {
      diagnostic(result, state, path, "MALFORMED_SCHEMA", "Schema allOf must be an array.");
    } else {
      allOf.forEach((branch) => validate(input, branch, document, path, depth + 1, result, state));
    }
  }

  for (const composition of ["anyOf", "oneOf"] as const) {
    const branches = schema[composition];
    if (branches === undefined) continue;
    if (!Array.isArray(branches) || branches.length === 0) {
      diagnostic(result, state, path, "MALFORMED_SCHEMA", `Schema ${composition} must be a non-empty array.`);
      continue;
    }
    if (branches.length > MAX_SCHEMA_NODES) {
      diagnostic(
        result,
        state,
        path,
        "SCHEMA_COMPOSITION_LIMIT",
        `The ${composition} schema exceeds the branch evaluation limit.`,
      );
      continue;
    }
    const branchResults = branches.map((branch) => {
      const branchResult: SchemaValidationResult = { issues: [], diagnostics: [] };
      const branchState: ValidationState = {
        nodes: state.nodes,
        activePairs: state.activePairs,
        issuePaths: new Set(),
        diagnosticIds: new Set(),
        issueLimitReached: false,
      };
      validate(input, branch, document, path, depth + 1, branchResult, branchState);
      state.nodes = branchState.nodes;
      return branchResult;
    });
    const successfulBranches = branchResults.filter(
      (branch) => branch.issues.length === 0 && branch.diagnostics.length === 0,
    ).length;
    const uncertainBranches = branchResults.some((branch) => branch.diagnostics.length > 0);
    if (composition === "anyOf" && successfulBranches > 0) continue;
    if (composition === "oneOf" && successfulBranches === 1 && !uncertainBranches) continue;
    if (uncertainBranches) {
      diagnostic(
        result,
        state,
        path,
        `UNSUPPORTED_${composition.toUpperCase()}`,
        `The ${composition} result is uncertain because one or more branches used unsupported schema features.`,
      );
    } else {
      issue(
        result,
        state,
        path,
        `${composition.toUpperCase()}_VIOLATION`,
        composition === "anyOf"
          ? "The value does not satisfy any allowed schema."
          : successfulBranches === 0
            ? "The value does not satisfy exactly one schema."
            : "The value satisfies more than one schema.",
      );
    }
  }

  for (const keyword of [
    "not",
    "if",
    "then",
    "else",
    "patternProperties",
    "propertyNames",
    "dependentRequired",
    "dependentSchemas",
    "dependencies",
    "contains",
    "prefixItems",
    "additionalItems",
    "unevaluatedItems",
    "unevaluatedProperties",
    "format",
    "contentEncoding",
    "contentMediaType",
  ]) {
    if (Object.hasOwn(schema, keyword)) {
      diagnostic(
        result,
        state,
        path,
        "UNSUPPORTED_SCHEMA_CONSTRUCT",
        `Schema keyword '${keyword}' is not evaluated by live response validation.`,
      );
    }
  }
  for (const keyword of Object.keys(schema)) {
    if (!knownSchemaKeywords.has(keyword) && !keyword.startsWith("x-")) {
      diagnostic(
        result,
        state,
        path,
        "UNSUPPORTED_SCHEMA_KEYWORD",
        `The schema keyword '${keyword.slice(0, 100)}' is not recognized and was not evaluated.`,
      );
    }
  }

  if (objectValue) leavePair(schema, objectValue, state);
}

export function validateValueAgainstSchema(
  value: unknown,
  schema: unknown,
  document: OpenApiDocument,
  path = "$",
): SchemaValidationResult {
  const result: SchemaValidationResult = { issues: [], diagnostics: [] };
  const state: ValidationState = {
    nodes: 0,
    activePairs: new WeakMap(),
    issuePaths: new Set(),
    diagnosticIds: new Set(),
    issueLimitReached: false,
  };
  validate(value, schema, document, path, 0, result, state);
  return result;
}
