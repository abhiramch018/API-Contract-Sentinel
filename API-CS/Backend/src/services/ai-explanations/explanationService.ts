import { randomUUID } from "node:crypto";
import type { CompatibilityFinding } from "../compatibility/types";
import type { ConsumerImpact } from "../consumer-impact/types";
import { AiExplanationError } from "./aiErrors";
import type { AiExplanationProvider } from "./aiProvider";
import { createConfiguredAiProvider } from "./providerFactory";
import type { AiProviderFactoryOptions } from "./providerFactory";
import { buildAiExplanationMessages } from "./promptBuilder";
import { sanitizeExplanationInput, boundedText } from "./inputSanitizer";
import type { SanitizedConsumerImpact } from "./inputSanitizer";
import { AI_OUTPUT_JSON_SCHEMA, parseAiModelResponse } from "./responseValidator";
import { calculateAiInputBudget, getAiRuntimeLimits } from "./tokenBudget";
import type { AiRuntimeLimits } from "./tokenBudget";
import { validateAiExplanationInput } from "./validationSchema";
import { logInfo, logWarn } from "../../utils/logger";
import type {
  AiExplanationInput,
  AiExplanationReport,
  AiModelConsumerExplanation,
  AiModelFindingExplanation,
  AiModelMigrationRecommendation,
} from "./types";

export interface AiExplanationRunOptions {
  provider?: AiExplanationProvider;
  providerFactoryOptions?: AiProviderFactoryOptions;
  limits?: Partial<AiRuntimeLimits>;
  signal?: AbortSignal;
  now?: () => Date;
  createId?: () => string;
}

function findingsForInput(input: AiExplanationInput): CompatibilityFinding[] {
  return input.compatibilityReport.findings.filter((finding) => finding.severity === "BREAKING");
}

function ensureModelCoverage<T extends { findingId: string }>(
  candidates: readonly T[],
  expected: readonly string[],
  label: string,
  diagnostics: Array<{ code: string; message: string }>,
): Map<string, T> {
  const expectedIds = new Set(expected);
  const accepted = new Map<string, T>();
  for (const candidate of candidates) {
    if (!expectedIds.has(candidate.findingId)) {
      diagnostics.push({
        code: "UNKNOWN_MODEL_FINDING_ID",
        message: "A model explanation referenced an unknown or non-breaking finding and was discarded.",
      });
      continue;
    }
    if (accepted.has(candidate.findingId)) {
      diagnostics.push({
        code: "DUPLICATE_MODEL_FINDING_ID",
        message: "The model returned duplicate finding explanations.",
      });
      throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT", diagnostics);
    }
    accepted.set(candidate.findingId, candidate);
  }
  if (accepted.size !== expectedIds.size) {
    diagnostics.push({
      code: "MISSING_MODEL_EXPLANATION",
      message: `The model did not explain every supplied ${label}; no partial explanation report was returned.`,
    });
    throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT", diagnostics);
  }
  return accepted;
}

function ensureConsumerCoverage(
  candidates: readonly AiModelConsumerExplanation[],
  expected: readonly string[],
  diagnostics: Array<{ code: string; message: string }>,
): Map<string, AiModelConsumerExplanation> {
  const expectedIds = new Set(expected);
  const accepted = new Map<string, AiModelConsumerExplanation>();
  for (const candidate of candidates) {
    if (!expectedIds.has(candidate.consumerId)) {
      diagnostics.push({
        code: "UNKNOWN_MODEL_CONSUMER_ID",
        message: "A model explanation referenced an unknown consumer and was discarded.",
      });
      continue;
    }
    if (accepted.has(candidate.consumerId)) {
      diagnostics.push({
        code: "DUPLICATE_MODEL_CONSUMER_ID",
        message: "The model returned duplicate consumer explanations.",
      });
      throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT", diagnostics);
    }
    accepted.set(candidate.consumerId, candidate);
  }
  if (accepted.size !== expectedIds.size) {
    diagnostics.push({
      code: "MISSING_MODEL_CONSUMER_EXPLANATION",
      message: "The model did not explain every supplied consumer impact; no partial explanation report was returned.",
    });
    throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT", diagnostics);
  }
  return accepted;
}

function sanitizeFindingExplanation(
  generated: AiModelFindingExplanation,
  deterministic: CompatibilityFinding,
) {
  return {
    findingId: deterministic.id,
    ruleCode: deterministic.code,
    explanation: boundedText(generated.explanation, 2_000),
    technicalImpact: boundedText(generated.technicalImpact, 2_000),
    likelyFailureScenario: boundedText(generated.likelyFailureScenario, 2_000),
    recommendedAction: boundedText(generated.recommendedAction, 2_000),
    confidence: boundedText(generated.confidence, 500),
  };
}

function buildConsumerExplanation(
  generated: AiModelConsumerExplanation,
  deterministic: ConsumerImpact,
  sanitized: SanitizedConsumerImpact | undefined,
) {
  return {
    consumerId: deterministic.consumerId,
    existingImpactLevel: deterministic.impactLevel,
    explanation: boundedText(generated.explanation, 2_000),
    affectedDependencies: sanitized?.affectedDependencies ?? [],
    recommendedActions: generated.recommendedActions.map((action) => boundedText(action, 1_000)),
  };
}

function sanitizeRecommendations(
  recommendations: readonly AiModelMigrationRecommendation[],
  breakingFindingIds: ReadonlySet<string>,
  diagnostics: Array<{ code: string; message: string }>,
): AiModelMigrationRecommendation[] {
  const result: AiModelMigrationRecommendation[] = [];
  for (const recommendation of recommendations) {
    const relatedFindingIds = [...new Set(recommendation.relatedFindingIds.filter((id) => {
      if (breakingFindingIds.has(id)) return true;
      diagnostics.push({
        code: "UNKNOWN_RECOMMENDATION_FINDING_ID",
        message: "A migration recommendation referenced a non-breaking or unknown finding.",
      });
      return false;
    }))];
    if (relatedFindingIds.length === 0) {
      diagnostics.push({
        code: "UNSUPPORTED_MIGRATION_RECOMMENDATION",
        message: "A recommendation with no valid breaking-finding reference was discarded.",
      });
      continue;
    }
    result.push({
      ...recommendation,
      relatedFindingIds,
      title: boundedText(recommendation.title, 250),
      description: boundedText(recommendation.description, 1_500),
      implementationGuidance: boundedText(recommendation.implementationGuidance, 2_500),
      rationale: boundedText(recommendation.rationale, 1_500),
    });
  }
  return result;
}

function deterministicUncertainties(input: AiExplanationInput): string[] {
  const uncertainties: string[] = [];
  if (!input.consumerImpactReport) {
    uncertainties.push("No consumer impact report was supplied; consumer exposure cannot be assessed.");
  } else if (input.consumerImpactReport.summary.noKnownImpact > 0) {
    uncertainties.push(
      "NO_KNOWN_IMPACT means no registered dependency matched; unregistered or undeclared use may still be affected.",
    );
  }
  if (input.compatibilityReport.diagnostics.length > 0) {
    uncertainties.push(
      "Compatibility diagnostics indicate that some contract changes may not have been fully analyzed.",
    );
  }
  return uncertainties;
}

function deterministicSummary(input: AiExplanationInput, recommendations: readonly AiModelMigrationRecommendation[]) {
  const breaking = input.compatibilityReport.summary.breakingChanges;
  const nonBreaking = input.compatibilityReport.summary.nonBreakingChanges;
  const consumers = input.consumerImpactReport?.summary;
  const direct = consumers?.directlyImpacted ?? 0;
  const possible = consumers?.possiblyImpacted ?? 0;
  const noKnown = consumers?.noKnownImpact ?? 0;
  const explanation = [
    `The deterministic compatibility analysis reports ${breaking} breaking and ${nonBreaking} non-breaking finding${input.compatibilityReport.summary.totalFindings === 1 ? "" : "s"}.`,
    consumers
      ? `Registered consumer impacts: ${direct} direct, ${possible} possible, and ${noKnown} with no known dependency match.`
      : "No consumer impact report was supplied, so registered-consumer impact counts are unavailable.",
    input.liveValidationReport
      ? `The live validation result is ${input.liveValidationReport.overallStatus} for HTTP ${input.liveValidationReport.actualStatusCode}.`
      : "",
  ].filter(Boolean).join(" ");
  const priorityRank = { REQUIRED: 0, RECOMMENDED: 1, OPTIONAL: 2 } as const;
  const remediationPriorities = [...recommendations]
    .sort((left, right) =>
      priorityRank[left.priority] - priorityRank[right.priority] ||
      (left.title < right.title ? -1 : left.title > right.title ? 1 : 0),
    )
    .slice(0, 10)
    .map((recommendation) => `${recommendation.priority}: ${recommendation.title}`);
  return {
    explanation,
    impact: breaking > 0 ? "BREAKING_CHANGES_DETECTED" as const : "NO_BREAKING_CHANGES_DETECTED" as const,
    breakingFindingCount: breaking,
    directlyImpactedConsumerCount: direct,
    possiblyImpactedConsumerCount: possible,
    noKnownImpactConsumerCount: noKnown,
    consumerImpactReportProvided: consumers !== undefined,
    remediationPriorities,
    knownUncertainties: deterministicUncertainties(input),
  };
}

function runtimeLimits(options: AiExplanationRunOptions): AiRuntimeLimits {
  const environment = options.providerFactoryOptions?.environment ?? process.env;
  const configured = getAiRuntimeLimits(environment);
  const merged = { ...configured, ...options.limits };
  if (
    !Number.isInteger(merged.timeoutMs) ||
    merged.timeoutMs < 1_000 ||
    merged.timeoutMs > 60_000 ||
    !Number.isInteger(merged.maximumInputCharacters) ||
    merged.maximumInputCharacters < 4_000 ||
    merged.maximumInputCharacters > 100_000 ||
    !Number.isInteger(merged.maximumOutputTokens) ||
    merged.maximumOutputTokens < 128 ||
    merged.maximumOutputTokens > 4_096
  ) {
    throw new AiExplanationError("AI_CONFIGURATION_INVALID");
  }
  return merged;
}

export function estimateAiExplanationInput(
  input: unknown,
  options: Pick<AiExplanationRunOptions, "limits" | "providerFactoryOptions"> = {},
) {
  const validatedInput = validateAiExplanationInput(input);
  const messages = buildAiExplanationMessages(sanitizeExplanationInput(validatedInput));
  const limits = runtimeLimits(options);
  return calculateAiInputBudget(messages, limits);
}

export async function generateAiExplanation(
  rawInput: unknown,
  options: AiExplanationRunOptions = {},
): Promise<AiExplanationReport> {
  const input = validateAiExplanationInput(rawInput);
  const evidence = sanitizeExplanationInput(input);
  const messages = buildAiExplanationMessages(evidence);
  const limits = runtimeLimits(options);
  const budget = calculateAiInputBudget(messages, limits);
  const providerFactoryOptions: AiProviderFactoryOptions = {
    ...options.providerFactoryOptions,
    ...(options.providerFactoryOptions?.environment
      ? {}
      : { environment: process.env }),
  };
  const provider = options.provider ?? createConfiguredAiProvider(providerFactoryOptions);
  if (!provider) throw new AiExplanationError("AI_PROVIDER_DISABLED");

  const breakingFindings = findingsForInput(input);
  const impactRecords = input.consumerImpactReport?.impacts ?? [];
  const modelExplainedConsumers = impactRecords.filter(
    (impact) => impact.impactLevel !== "NO_KNOWN_IMPACT",
  );
  const responseFormat = {
    type: "json_schema" as const,
    jsonSchema: {
      name: "api_contract_explanation",
      strict: true,
      schema: AI_OUTPUT_JSON_SCHEMA,
    },
  };

  async function executeAttempt(
    attemptMessages: typeof messages,
    maxOutputTokens: number,
  ) {
    const inference = await provider!.generate({
      messages: attemptMessages,
      maxOutputTokens,
      responseFormat,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (Buffer.byteLength(inference.content, "utf8") > 256 * 1024) {
      throw new AiExplanationError("AI_OUTPUT_TOO_LARGE");
    }
    const modelOutput = parseAiModelResponse(inference.content);
    const diagnostics: Array<{ code: string; message: string }> = [];
    const findingOutput = ensureModelCoverage(
      modelOutput.findingExplanations,
      breakingFindings.map((finding) => finding.id),
      "breaking finding",
      diagnostics,
    );
    const consumerOutput = ensureConsumerCoverage(
      modelOutput.consumerExplanations,
      modelExplainedConsumers.map((impact) => impact.consumerId),
      diagnostics,
    );
    return { inference, modelOutput, diagnostics, findingOutput, consumerOutput };
  }

  let attemptResult: Awaited<ReturnType<typeof executeAttempt>>;
  try {
    attemptResult = await executeAttempt(messages, limits.maximumOutputTokens);
  } catch (error) {
    if (
      !(error instanceof AiExplanationError) ||
      error.code !== "AI_INVALID_MODEL_OUTPUT" ||
      options.signal?.aborted
    ) {
      throw error;
    }
    const repairInstruction =
      "Your previous response failed strict JSON schema validation. Return ONLY a single raw JSON object with the exact required keys (findingExplanations, consumerExplanations, migrationRecommendations, uncertainties), no markdown code fences, no conversational text, and no extra properties.";
    const repairMessages = [
      ...messages,
      { role: "user" as const, content: repairInstruction },
    ];
    const repairCharacters = repairMessages.reduce((sum, msg) => sum + msg.content.length, 0);
    if (repairCharacters > limits.maximumInputCharacters) {
      throw error;
    }
    logWarn("ai.explanation.repair_retry", {
      provider: provider.provider,
      model: provider.model,
      diagnosticCodes: error.diagnostics.map((d) => d.code),
    });
    const retryTokens = Math.min(4_096, Math.max(limits.maximumOutputTokens, 1_600));
    attemptResult = await executeAttempt(repairMessages, retryTokens);
  }

  const { inference, modelOutput, diagnostics, findingOutput, consumerOutput } = attemptResult;
  logInfo("ai.explanation.validated", {
    provider: inference.provider,
    model: inference.model,
    structuredOutput: inference.structuredOutput,
    breakingFindings: breakingFindings.length,
    consumerExplanations: consumerOutput.size,
  });
  const breakingFindingIds = new Set(breakingFindings.map((finding) => finding.id));
  const migrationRecommendations = sanitizeRecommendations(
    modelOutput.migrationRecommendations,
    breakingFindingIds,
    diagnostics,
  );
  if (breakingFindings.length === 0 && modelOutput.migrationRecommendations.length > 0) {
    diagnostics.push({
      code: "RECOMMENDATIONS_WITHOUT_BREAKING_FINDINGS",
      message: "Migration recommendations without deterministic breaking findings were discarded.",
    });
    migrationRecommendations.length = 0;
  }

  const sanitizedConsumers = new Map(evidence.consumers.map((consumer) => [consumer.consumerId, consumer]));
  const findingExplanations = breakingFindings.map((finding) => {
    const generated = findingOutput.get(finding.id);
    if (!generated) throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT");
    return sanitizeFindingExplanation(generated, finding);
  });
  const consumerExplanations = impactRecords.map((impact) => {
    const generated = consumerOutput.get(impact.consumerId);
    if (impact.impactLevel === "NO_KNOWN_IMPACT") {
      return {
        consumerId: impact.consumerId,
        existingImpactLevel: impact.impactLevel,
        explanation: "No registered dependency matched the breaking findings; this does not establish that no consumer is affected.",
        affectedDependencies: sanitizedConsumers.get(impact.consumerId)?.affectedDependencies ?? [],
        recommendedActions: ["Confirm the consumer registry includes all actual API usage."],
      };
    }
    if (!generated) throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT");
    return buildConsumerExplanation(
      generated,
      impact,
      sanitizedConsumers.get(impact.consumerId),
    );
  });
  const uncertainties = [
    ...new Set([
      ...modelOutput.uncertainties.map((text) => boundedText(text, 1_000)),
      ...deterministicUncertainties(input),
    ]),
  ].slice(0, 50);

  const liveValidation = input.liveValidationReport;
  return {
    explanationId: (options.createId ?? randomUUID)(),
    generatedAt: (options.now ?? (() => new Date()))().toISOString(),
    provider: boundedText(inference.provider, 100),
    model: boundedText(inference.model, 200),
    overallSummary: deterministicSummary(input, migrationRecommendations),
    ...(liveValidation
      ? {
          liveValidation: {
            validationId: liveValidation.validationId,
            overallStatus: liveValidation.overallStatus,
            actualStatusCode: liveValidation.actualStatusCode,
            checks: {
              total: liveValidation.summary.totalChecks,
              passed: liveValidation.summary.passed,
              failed: liveValidation.summary.failed,
              warnings: liveValidation.summary.warnings,
            },
          },
        }
      : {}),
    findingExplanations,
    consumerExplanations,
    migrationRecommendations,
    uncertainties,
    diagnostics: diagnostics.slice(0, 100),
    usageEstimate: {
      inputCharacters: budget.inputCharacters,
      estimatedInputTokens: budget.estimatedInputTokens,
      maximumOutputTokens: budget.maximumOutputTokens,
      tokenEstimateMethod: "CHARACTER_HEURISTIC",
    },
  };
}
