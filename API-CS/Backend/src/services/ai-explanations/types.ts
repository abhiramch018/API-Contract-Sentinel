import type { CompatibilityReport } from "../compatibility/types";
import type { ConsumerImpactReport } from "../consumer-impact/types";
import type { LiveValidationReport } from "../live-validation/types";

export interface AiExplanationInput {
  compatibilityReport: CompatibilityReport;
  consumerImpactReport?: ConsumerImpactReport;
  liveValidationReport?: LiveValidationReport;
}

export type AiModelPriority = "REQUIRED" | "RECOMMENDED" | "OPTIONAL";

export type AiRecommendationCategory =
  | "REQUEST"
  | "RESPONSE"
  | "CONSUMER"
  | "TESTING"
  | "ROLLOUT"
  | "GENERAL";

export interface AiModelFindingExplanation {
  findingId: string;
  explanation: string;
  technicalImpact: string;
  likelyFailureScenario: string;
  recommendedAction: string;
  confidence: string;
}

export interface AiModelConsumerExplanation {
  consumerId: string;
  explanation: string;
  recommendedActions: string[];
}

export interface AiModelMigrationRecommendation {
  relatedFindingIds: string[];
  priority: AiModelPriority;
  category: AiRecommendationCategory;
  title: string;
  description: string;
  implementationGuidance: string;
  rationale: string;
}

export interface AiModelResponse {
  findingExplanations: AiModelFindingExplanation[];
  consumerExplanations: AiModelConsumerExplanation[];
  migrationRecommendations: AiModelMigrationRecommendation[];
  uncertainties: string[];
}

export interface AiFindingExplanation extends AiModelFindingExplanation {
  ruleCode: CompatibilityReport["findings"][number]["code"];
}

export interface AiConsumerExplanation extends AiModelConsumerExplanation {
  existingImpactLevel: ConsumerImpactReport["impacts"][number]["impactLevel"];
  affectedDependencies: string[];
}

export interface AiExplanationDiagnostic {
  code: string;
  message: string;
}

export interface AiExplanationReport {
  explanationId: string;
  generatedAt: string;
  provider: string;
  model: string;
  overallSummary: {
    explanation: string;
    impact: "BREAKING_CHANGES_DETECTED" | "NO_BREAKING_CHANGES_DETECTED";
    breakingFindingCount: number;
    directlyImpactedConsumerCount: number;
    possiblyImpactedConsumerCount: number;
    noKnownImpactConsumerCount: number;
    consumerImpactReportProvided: boolean;
    remediationPriorities: string[];
    knownUncertainties: string[];
  };
  liveValidation?: {
    validationId: string;
    overallStatus: "PASS" | "FAIL" | "WARNING";
    actualStatusCode: number;
    checks: {
      total: number;
      passed: number;
      failed: number;
      warnings: number;
    };
  };
  findingExplanations: AiFindingExplanation[];
  consumerExplanations: AiConsumerExplanation[];
  migrationRecommendations: AiModelMigrationRecommendation[];
  uncertainties: string[];
  diagnostics: AiExplanationDiagnostic[];
  usageEstimate: {
    inputCharacters: number;
    estimatedInputTokens: number;
    maximumOutputTokens: number;
    tokenEstimateMethod: "CHARACTER_HEURISTIC";
  };
}

export interface AiExplanationBudget {
  inputCharacters: number;
  estimatedInputTokens: number;
  maximumInputCharacters: number;
  maximumOutputTokens: number;
  tokenEstimateMethod: "CHARACTER_HEURISTIC";
}
