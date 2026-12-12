import { AiExplanationError } from "./aiErrors";
import { aiModelResponseSchema } from "./validationSchema";
import type { AiModelResponse } from "./types";
import { logWarn } from "../../utils/logger";

const textField = { type: "string", minLength: 1 } as const;
const stringArray = {
  type: "array",
  items: textField,
} as const;

const findingExplanationSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "findingId",
    "explanation",
    "technicalImpact",
    "likelyFailureScenario",
    "recommendedAction",
    "confidence",
  ],
  properties: {
    findingId: textField,
    explanation: textField,
    technicalImpact: textField,
    likelyFailureScenario: textField,
    recommendedAction: textField,
    confidence: textField,
  },
} as const;

const consumerExplanationSchema = {
  type: "object",
  additionalProperties: false,
  required: ["consumerId", "explanation", "recommendedActions"],
  properties: {
    consumerId: textField,
    explanation: textField,
    recommendedActions: stringArray,
  },
} as const;

const migrationRecommendationSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "relatedFindingIds",
    "priority",
    "category",
    "title",
    "description",
    "implementationGuidance",
    "rationale",
  ],
  properties: {
    relatedFindingIds: { type: "array", minItems: 1, items: textField },
    priority: { type: "string", enum: ["REQUIRED", "RECOMMENDED", "OPTIONAL"] },
    category: {
      type: "string",
      enum: ["REQUEST", "RESPONSE", "CONSUMER", "TESTING", "ROLLOUT", "GENERAL"],
    },
    title: textField,
    description: textField,
    implementationGuidance: textField,
    rationale: textField,
  },
} as const;

export const AI_OUTPUT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "findingExplanations",
    "consumerExplanations",
    "migrationRecommendations",
    "uncertainties",
  ],
  properties: {
    findingExplanations: {
      type: "array",
      items: findingExplanationSchema,
    },
    consumerExplanations: {
      type: "array",
      items: consumerExplanationSchema,
    },
    migrationRecommendations: {
      type: "array",
      items: migrationRecommendationSchema,
    },
    uncertainties: stringArray,
  },
} as const;

function extractBalancedJsonObject(text: string): string | undefined {
  const start = text.indexOf("{");
  if (start === -1) return undefined;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index++) {
    const ch = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return text.slice(start, index + 1);
      }
    }
  }
  return undefined;
}

export function extractJsonCandidate(content: string): string {
  const trimmed = content.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    return trimmed;
  }
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch?.[1]) {
    const inner = fenceMatch[1].trim();
    if (inner.startsWith("{")) return inner;
    const innerObject = extractBalancedJsonObject(inner);
    if (innerObject) return innerObject;
  }
  return extractBalancedJsonObject(trimmed) ?? trimmed;
}

export function parseAiModelResponse(content: string): AiModelResponse {
  const candidate = extractJsonCandidate(content);
  let decoded: unknown;
  try {
    decoded = JSON.parse(candidate);
  } catch {
    logWarn("ai.response.json_parse_failed", {
      rawLength: content.length,
      candidateLength: candidate.length,
    });
    throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT");
  }
  const parsed = aiModelResponseSchema.safeParse(decoded);
  if (!parsed.success) {
    logWarn("ai.response.schema_validation_failed", {
      issueCount: parsed.error.issues.length,
      issuePaths: parsed.error.issues.slice(0, 10).map((issue) => ({
        path: issue.path.join(".") || "(root)",
        code: issue.code,
      })),
    });
    throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT");
  }
  return parsed.data;
}

