import type { CompatibilityFinding } from "../compatibility/types";
import { matchFindingToDependency } from "./dependencyMatcher";
import { explainFindingImpact } from "./impactExplanation";
import { compareText } from "./impactUtils";
import type {
  AffectedOperation,
  ConsumerDependency,
  ConsumerImpactDetail,
  ConsumerImpactLevel,
  ConsumerManifest,
} from "./types";

export interface MappedFindingImpact {
  finding: CompatibilityFinding;
  impactLevel: Exclude<ConsumerImpactLevel, "NO_KNOWN_IMPACT">;
  affectedOperations: AffectedOperation[];
  explanation: string[];
  detail: ConsumerImpactDetail;
}

const methodDisplayNames: Record<ConsumerDependency["method"], AffectedOperation["method"]> = {
  get: "GET",
  post: "POST",
  put: "PUT",
  patch: "PATCH",
  delete: "DELETE",
  options: "OPTIONS",
  head: "HEAD",
  trace: "TRACE",
};

function operationForDependency(dependency: ConsumerDependency): AffectedOperation {
  return {
    method: methodDisplayNames[dependency.method],
    path: dependency.path,
  };
}

function compareOperations(left: AffectedOperation, right: AffectedOperation): number {
  return compareText(left.path, right.path) || compareText(left.method, right.method);
}

function impactRank(impactLevel: ConsumerImpactLevel): number {
  return impactLevel === "DIRECT_IMPACT" ? 2 : 1;
}

function createFindingDetail(finding: CompatibilityFinding): ConsumerImpactDetail {
  return {
    findingId: finding.id,
    ...(finding.propertyPath ? { propertyPath: finding.propertyPath } : {}),
    ...(finding.parameterName ? { parameterName: finding.parameterName } : {}),
    ...(finding.parameterIn ? { parameterIn: finding.parameterIn } : {}),
    ...(finding.responseStatusCode ? { responseStatusCode: finding.responseStatusCode } : {}),
    ...(finding.mediaType ? { mediaType: finding.mediaType } : {}),
  };
}

export function mapFindingToConsumer(
  finding: CompatibilityFinding,
  consumer: ConsumerManifest,
): MappedFindingImpact | undefined {
  const dependencyMatches: Array<{
    dependency: ConsumerDependency;
    impactLevel: Exclude<ConsumerImpactLevel, "NO_KNOWN_IMPACT">;
  }> = [];

  for (const dependency of consumer.dependencies) {
    const impactLevel = matchFindingToDependency(finding, dependency);
    if (impactLevel === "DIRECT_IMPACT" || impactLevel === "POSSIBLE_IMPACT") {
      dependencyMatches.push({ dependency, impactLevel });
    }
  }
  if (dependencyMatches.length === 0) return undefined;

  const impactLevel = dependencyMatches.reduce<Exclude<ConsumerImpactLevel, "NO_KNOWN_IMPACT">>(
    (bestMatch, match) =>
      impactRank(match.impactLevel) > impactRank(bestMatch) ? match.impactLevel : bestMatch,
    "POSSIBLE_IMPACT",
  );
  const bestMatches = dependencyMatches.filter((match) => match.impactLevel === impactLevel);
  const affectedOperations = new Map<string, AffectedOperation>();
  const explanations = new Set<string>();

  for (const { dependency } of bestMatches) {
    const operation = operationForDependency(dependency);
    affectedOperations.set(`${operation.method}\u0000${operation.path}`, operation);
    explanations.add(explainFindingImpact(finding, dependency, impactLevel));
  }

  return {
    finding,
    impactLevel,
    affectedOperations: [...affectedOperations.values()].sort(compareOperations),
    explanation: [...explanations].sort(compareText),
    detail: createFindingDetail(finding),
  };
}
