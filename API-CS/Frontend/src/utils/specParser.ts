import yaml from "js-yaml";
import type { ConsumerManifest, OpenApiDocument } from "@/types/analysis";

export interface ParsedSpecResult {
  ok: true;
  document: OpenApiDocument;
  format: "json" | "yaml";
}

export interface ParsedSpecError {
  ok: false;
  message: string;
}

export function parseSpecificationText(
  rawText: string,
): ParsedSpecResult | ParsedSpecError {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, message: "Specification input is empty." };
  }

  const looksLikeJson = trimmed.startsWith("{") || trimmed.startsWith("[");

  if (looksLikeJson) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        return { ok: false, message: "OpenAPI document must be a JSON object." };
      }
      return {
        ok: true,
        document: parsed as OpenApiDocument,
        format: "json",
      };
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error ? `Invalid JSON: ${error.message}` : "Invalid JSON.",
      };
    }
  }

  try {
    const parsed: unknown = yaml.load(trimmed);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, message: "OpenAPI YAML must parse to an object." };
    }
    return {
      ok: true,
      document: parsed as OpenApiDocument,
      format: "yaml",
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? `Invalid YAML: ${error.message}` : "Invalid YAML.",
    };
  }
}

export function parseConsumerManifestsText(
  rawText: string,
): { ok: true; manifests: ConsumerManifest[] } | { ok: false; message: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: true, manifests: [] };
  }

  try {
    const parsed: unknown = trimmed.startsWith("[") || trimmed.startsWith("{")
      ? JSON.parse(trimmed)
      : yaml.load(trimmed);

    if (!Array.isArray(parsed)) {
      return {
        ok: false,
        message: "Consumer manifests must be a JSON or YAML array.",
      };
    }

    for (let i = 0; i < parsed.length; i += 1) {
      const item = parsed[i] as Record<string, unknown> | null;
      if (!item || typeof item !== "object") {
        return { ok: false, message: `Manifest at index ${i} must be an object.` };
      }
      if (typeof item.consumerId !== "string" || !item.consumerId.trim()) {
        return {
          ok: false,
          message: `Manifest at index ${i} is missing a valid consumerId.`,
        };
      }
      if (typeof item.name !== "string" || !item.name.trim()) {
        return {
          ok: false,
          message: `Manifest "${String(item.consumerId)}" is missing a valid name.`,
        };
      }
      if (!Array.isArray(item.dependencies)) {
        return {
          ok: false,
          message: `Manifest "${String(item.consumerId)}" must include a dependencies array.`,
        };
      }
    }

    return { ok: true, manifests: parsed as ConsumerManifest[] };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? `Failed to parse consumer manifests: ${error.message}`
          : "Invalid consumer manifests format.",
    };
  }
}
