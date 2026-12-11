import { AiExplanationError } from "./aiErrors";
import type { AiExplanationProvider } from "./aiProvider";
import {
  createOpenRouterAiProvider,
  type OpenRouterAiProviderOptions,
} from "./openRouterAiProvider";
import { getAiRuntimeLimits } from "./tokenBudget";

export interface AiProviderFactoryOptions {
  environment?: NodeJS.ProcessEnv;
  openRouterProviderFactory?: (options: OpenRouterAiProviderOptions) => AiExplanationProvider;
  fetchImpl?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
}

export function createConfiguredAiProvider(
  options: AiProviderFactoryOptions = {},
): AiExplanationProvider | undefined {
  const environment = options.environment ?? process.env;
  const enabled = environment.AI_ENABLED?.trim().toLowerCase();
  if (enabled === undefined || enabled === "" || enabled === "false") return undefined;
  if (enabled !== "true") throw new AiExplanationError("AI_CONFIGURATION_INVALID");

  const providerName = environment.AI_PROVIDER?.trim().toLowerCase();
  if (providerName !== "openrouter") {
    throw new AiExplanationError("AI_CONFIGURATION_INVALID");
  }

  const baseUrl = environment.OPENROUTER_BASE_URL;
  const apiKey = environment.OPENROUTER_API_KEY;
  const model = environment.OPENROUTER_MODEL;
  if (!baseUrl || !apiKey || !model) {
    throw new AiExplanationError("AI_CONFIGURATION_INVALID");
  }

  const limits = getAiRuntimeLimits(environment);
  return (options.openRouterProviderFactory ?? createOpenRouterAiProvider)({
    baseUrl,
    apiKey,
    model,
    timeoutMs: limits.timeoutMs,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  });
}
