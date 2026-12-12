import { AiExplanationError } from "./aiErrors";
import type { AiChatMessage } from "./aiProvider";
import type { AiExplanationBudget } from "./types";

export interface AiRuntimeLimits {
  timeoutMs: number;
  maximumInputCharacters: number;
  maximumOutputTokens: number;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_INPUT_CHARACTERS = 48_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 1_600;

function configuredInteger(
  environment: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const raw = environment[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < minimum || value > maximum) {
    throw new AiExplanationError("AI_CONFIGURATION_INVALID");
  }
  return value;
}

export function getAiRuntimeLimits(
  environment: NodeJS.ProcessEnv = process.env,
): AiRuntimeLimits {
  return {
    timeoutMs: configuredInteger(environment, "OPENROUTER_TIMEOUT_MS", DEFAULT_TIMEOUT_MS, 1_000, 60_000),
    maximumInputCharacters: configuredInteger(
      environment,
      "AI_MAX_INPUT_CHARACTERS",
      DEFAULT_MAX_INPUT_CHARACTERS,
      4_000,
      100_000,
    ),
    maximumOutputTokens: configuredInteger(
      environment,
      "AI_MAX_OUTPUT_TOKENS",
      DEFAULT_MAX_OUTPUT_TOKENS,
      128,
      4_096,
    ),
  };
}

export function calculateAiInputBudget(
  messages: readonly AiChatMessage[],
  limits: Pick<AiRuntimeLimits, "maximumInputCharacters" | "maximumOutputTokens">,
): AiExplanationBudget {
  const inputCharacters = messages.reduce(
    (total, message) => total + message.content.length,
    0,
  );
  if (inputCharacters > limits.maximumInputCharacters) {
    throw new AiExplanationError("AI_INPUT_TOO_LARGE");
  }
  return {
    inputCharacters,
    estimatedInputTokens: Math.ceil(inputCharacters / 4),
    maximumInputCharacters: limits.maximumInputCharacters,
    maximumOutputTokens: limits.maximumOutputTokens,
    tokenEstimateMethod: "CHARACTER_HEURISTIC",
  };
}
