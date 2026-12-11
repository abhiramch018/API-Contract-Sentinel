import { AiExplanationError } from "./aiErrors";
import { aiModelResponseSchema } from "./validationSchema";
import type { AiModelResponse } from "./types";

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

export function parseAiModelResponse(content: string): AiModelResponse {
  let decoded: unknown;
  try {
    decoded = JSON.parse(content);
  } catch {
    throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT");
  }
  const parsed = aiModelResponseSchema.safeParse(decoded);
  if (!parsed.success) throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT");
  return parsed.data;
}

