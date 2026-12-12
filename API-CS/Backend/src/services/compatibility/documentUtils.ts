import type { OpenApiDocument } from "./types";

export type RecordValue = Record<string, unknown>;

export type ReferenceResolution =
  | { kind: "resolved"; value: RecordValue; hasSiblings: boolean; pointer?: string }
  | { kind: "external"; reference: string }
  | { kind: "cycle"; reference: string }
  | { kind: "unresolved"; reference: string };

export function isRecord(value: unknown): value is RecordValue {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function getRecord(value: unknown): RecordValue | undefined {
  return isRecord(value) ? value : undefined;
}

export function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function stableSerialize(value: unknown): string {
  type Frame =
    | { kind: "value"; value: unknown }
    | { kind: "text"; value: string }
    | { kind: "leave"; value: object };

  const active = new WeakSet<object>();
  const stack: Frame[] = [{ kind: "value", value }];
  const output: string[] = [];

  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) continue;
    if (frame.kind === "text") {
      output.push(frame.value);
      continue;
    }
    if (frame.kind === "leave") {
      active.delete(frame.value);
      continue;
    }

    const currentValue = frame.value;
    if (Array.isArray(currentValue)) {
      if (active.has(currentValue)) {
        throw new TypeError("Cannot stably serialize a circular value.");
      }
      active.add(currentValue);
      stack.push({ kind: "leave", value: currentValue });
      stack.push({ kind: "text", value: "]" });
      for (let index = currentValue.length - 1; index >= 0; index -= 1) {
        stack.push({ kind: "value", value: currentValue[index] });
        if (index > 0) stack.push({ kind: "text", value: "," });
      }
      stack.push({ kind: "text", value: "[" });
      continue;
    }

    if (isRecord(currentValue)) {
      if (active.has(currentValue)) {
        throw new TypeError("Cannot stably serialize a circular value.");
      }
      active.add(currentValue);
      stack.push({ kind: "leave", value: currentValue });
      const entries = Object.keys(currentValue)
        .sort(compareText)
        .map((key) => [key, currentValue[key]] as const);
      stack.push({ kind: "text", value: "}" });
      for (let index = entries.length - 1; index >= 0; index -= 1) {
        const entry = entries[index];
        if (!entry) continue;
        stack.push({ kind: "value", value: entry[1] });
        stack.push({ kind: "text", value: ":" });
        stack.push({ kind: "text", value: JSON.stringify(entry[0]) });
        if (index > 0) stack.push({ kind: "text", value: "," });
      }
      stack.push({ kind: "text", value: "{" });
      continue;
    }

    output.push(JSON.stringify(currentValue) ?? String(currentValue));
  }

  return output.join("");
}

function resolveJsonPointer(document: OpenApiDocument, reference: string): unknown {
  if (reference === "#") return document;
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
      continue;
    }

    if (!isRecord(current) || !Object.hasOwn(current, token)) return undefined;
    current = current[token];
  }
  return current;
}

export function encodeJsonPointer(segments: readonly (string | number)[]): string {
  return `/${segments.map((segment) => String(segment).replace(/~/g, "~0").replace(/\//g, "~1")).join("/")}`;
}

export function appendJsonPointer(
  pointer: string,
  ...segments: readonly (string | number)[]
): string;
export function appendJsonPointer(
  pointer: undefined,
  ...segments: readonly (string | number)[]
): undefined;
export function appendJsonPointer(
  pointer: string | undefined,
  ...segments: readonly (string | number)[]
): string | undefined;
export function appendJsonPointer(
  pointer: string | undefined,
  ...segments: readonly (string | number)[]
): string | undefined {
  if (pointer === undefined) return undefined;
  const suffix = segments
    .map((segment) => String(segment).replace(/~/g, "~0").replace(/\//g, "~1"))
    .join("/");
  if (suffix.length === 0) return pointer;
  return `${pointer}/${suffix}`;
}

function referencePointer(reference: string): string | undefined {
  if (reference === "#") return "";
  if (!reference.startsWith("#/")) return undefined;
  try {
    const segments = reference.slice(2).split("/").map((token) =>
      decodeURIComponent(token).replace(/~1/g, "/").replace(/~0/g, "~"),
    );
    return encodeJsonPointer(segments);
  } catch {
    return undefined;
  }
}

export function resolveDocumentReference(
  value: unknown,
  document: OpenApiDocument,
  sourcePointer?: string,
): ReferenceResolution {
  if (!isRecord(value)) return { kind: "unresolved", reference: "" };

  let current: RecordValue = value;
  let hasSiblings = false;
  let resolvedPointer = sourcePointer;
  const seenReferences = new Set<string>();

  while (Object.hasOwn(current, "$ref")) {
    const reference = current.$ref;
    if (typeof reference !== "string") {
      return { kind: "unresolved", reference: String(reference) };
    }
    if (!reference.startsWith("#")) {
      return {
        kind: "external",
        reference,
      };
    }
    if (seenReferences.has(reference)) return { kind: "cycle", reference };
    seenReferences.add(reference);

    const target = resolveJsonPointer(document, reference);
    if (!isRecord(target)) return { kind: "unresolved", reference };

    if (Object.keys(current).some((key) => key !== "$ref")) hasSiblings = true;
    current = target;
    resolvedPointer = referencePointer(reference);
  }

  return {
    kind: "resolved",
    value: current,
    hasSiblings,
    ...(resolvedPointer !== undefined ? { pointer: resolvedPointer } : {}),
  };
}

function mediaRangeCovers(range: string, value: string): boolean {
  const [rangeMajor, rangeMinor] = range.toLowerCase().split("/");
  const [valueMajor, valueMinor] = value.toLowerCase().split("/");
  if (rangeMajor === "*") return true;
  return (
    rangeMajor !== undefined &&
    rangeMinor !== undefined &&
    rangeMajor === valueMajor &&
    (rangeMinor === "*" || rangeMinor === valueMinor)
  );
}

function mediaTypeMatches(
  oldMediaType: string,
  newMediaType: string,
  direction: "request" | "response",
): boolean {
  const oldType = oldMediaType.toLowerCase();
  const newType = newMediaType.toLowerCase();
  if (oldType === newType) return true;
  return direction === "response"
    ? mediaRangeCovers(oldType, newType)
    : mediaRangeCovers(newType, oldType);
}

export function findMatchingMediaTypes(
  oldMediaType: string,
  newContent: RecordValue,
  direction: "request" | "response" = "response",
): string[] {
  return Object.keys(newContent)
    .filter((mediaType) => mediaTypeMatches(oldMediaType, mediaType, direction))
    .sort(compareText);
}

export function findMatchingResponseStatus(
  oldStatus: string,
  newResponses: RecordValue,
): string | undefined {
  if (Object.hasOwn(newResponses, oldStatus)) return oldStatus;

  // A class response covers one concrete status; default is the final fallback for any old status.
  if (/^[1-5]\d\d$/.test(oldStatus)) {
    const statusClass = `${oldStatus[0]}XX`;
    const classMatch = Object.keys(newResponses).find(
      (status) => status.toUpperCase() === statusClass,
    );
    if (classMatch) return classMatch;
  }

  const defaultMatch = Object.keys(newResponses).find(
    (status) => status.toLowerCase() === "default",
  );
  return defaultMatch;
}
