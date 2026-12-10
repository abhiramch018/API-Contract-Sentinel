import type { CompatibilityReport } from "../compatibility/types";
import { validateConsumerManifests } from "./consumerManifestSchema";
import { compareText } from "./impactUtils";
import { mapFindingToConsumer } from "./findingMapper";
import type {
  AffectedOperation,
  ConsumerImpact,
  ConsumerImpactDetail,
  ConsumerImpactDiagnostic,
  ConsumerImpactLevel,
  ConsumerImpactReport,
  ConsumerManifest,
} from "./types";

function compareFindings(
  left: CompatibilityReport["findings"][number],
  right: CompatibilityReport["findings"][number],
): number {
  return (
    compareText(left.path, right.path) ||
    compareText(left.method ?? "", right.method ?? "") ||
    compareText(left.code, right.code) ||
    compareText(left.propertyPath ?? "", right.propertyPath ?? "") ||
    compareText(left.responseStatusCode ?? "", right.responseStatusCode ?? "") ||
    compareText(left.mediaType ?? "", right.mediaType ?? "") ||
    compareText(left.id, right.id)
  );
}

function compareOperations(left: AffectedOperation, right: AffectedOperation): number {
  return compareText(left.path, right.path) || compareText(left.method, right.method);
}

function compareDetails(left: ConsumerImpactDetail, right: ConsumerImpactDetail): number {
  return (
    compareText(left.findingId, right.findingId) ||
    compareText(left.propertyPath ?? "", right.propertyPath ?? "") ||
    compareText(left.parameterIn ?? "", right.parameterIn ?? "") ||
    compareText(left.parameterName ?? "", right.parameterName ?? "") ||
    compareText(left.responseStatusCode ?? "", right.responseStatusCode ?? "") ||
    compareText(left.mediaType ?? "", right.mediaType ?? "")
  );
}

function createConsumerImpact(
  consumer: ConsumerManifest,
  compatibilityReport: CompatibilityReport,
): ConsumerImpact {
  const mappedFindings = compatibilityReport.findings
    .filter((finding) => finding.severity === "BREAKING")
    .slice()
    .sort(compareFindings)
    .map((finding) => mapFindingToConsumer(finding, consumer))
    .filter((finding) => finding !== undefined);

  const uniqueByFindingId = new Map(
    mappedFindings.map((mappedFinding) => [mappedFinding.finding.id, mappedFinding]),
  );
  const uniqueMatches = [...uniqueByFindingId.values()];
  const impactLevel: ConsumerImpactLevel =
    uniqueMatches.length === 0
      ? "NO_KNOWN_IMPACT"
      : uniqueMatches.some((mappedFinding) => mappedFinding.impactLevel === "DIRECT_IMPACT")
        ? "DIRECT_IMPACT"
        : "POSSIBLE_IMPACT";

  if (impactLevel === "NO_KNOWN_IMPACT") {
    return {
      consumerId: consumer.consumerId,
      consumerName: consumer.name,
      impactLevel,
      findingIds: [],
      affectedOperations: [],
      explanations: ["No declared dependency matches a breaking compatibility finding."],
      affectedDetails: [],
    };
  }

  const relevantMatches = uniqueMatches;
  const findingIds = [...new Set(relevantMatches.map((mappedFinding) => mappedFinding.finding.id))]
    .sort(compareText);
  const operations = new Map<string, AffectedOperation>();
  const details = new Map<string, ConsumerImpactDetail>();
  const explanations = new Set<string>();

  for (const mappedFinding of relevantMatches) {
    for (const operation of mappedFinding.affectedOperations) {
      operations.set(`${operation.method}\u0000${operation.path}`, operation);
    }
    details.set(mappedFinding.detail.findingId, mappedFinding.detail);
    for (const explanation of mappedFinding.explanation) explanations.add(explanation);
  }

  return {
    consumerId: consumer.consumerId,
    consumerName: consumer.name,
    impactLevel,
    findingIds,
    affectedOperations: [...operations.values()].sort(compareOperations),
    explanations: [...explanations].sort(compareText),
    affectedDetails: [...details.values()].sort(compareDetails),
  };
}

function createCompatibilityDiagnostics(
  compatibilityReport: CompatibilityReport,
  consumers: readonly ConsumerManifest[],
): ConsumerImpactDiagnostic[] {
  return compatibilityReport.diagnostics
    .slice()
    .sort(
      (left, right) =>
        compareText(left.path, right.path) ||
        compareText(left.method ?? "", right.method ?? "") ||
        compareText(left.code, right.code) ||
        compareText(left.id, right.id),
    )
    .map((diagnostic) => {
      const affectedConsumerIds = consumers
        .filter((consumer) =>
          consumer.dependencies.some(
            (dependency) =>
              dependency.path === diagnostic.path &&
              (!diagnostic.method || dependency.method === diagnostic.method),
          ),
        )
        .map((consumer) => consumer.consumerId)
        .sort(compareText);

      return {
        id: JSON.stringify(["COMPATIBILITY_DIAGNOSTIC_UNMAPPED", diagnostic.id]),
        code: "COMPATIBILITY_DIAGNOSTIC_UNMAPPED",
        compatibilityDiagnosticId: diagnostic.id,
        message: `Compatibility analysis reported '${diagnostic.code}' and could not fully classify this change; consumers of the affected operation may still be impacted.`,
        affectedConsumerIds,
      };
    });
}

export function analyzeConsumerImpact(
  compatibilityReport: CompatibilityReport,
  consumerManifests: readonly ConsumerManifest[],
): ConsumerImpactReport {
  const validatedConsumers = validateConsumerManifests([...consumerManifests])
    .slice()
    .sort((left, right) => compareText(left.consumerId, right.consumerId));

  const impacts = validatedConsumers
    .map((consumer) => createConsumerImpact(consumer, compatibilityReport))
    .sort((left, right) => compareText(left.consumerId, right.consumerId));

  return {
    summary: {
      totalConsumers: impacts.length,
      directlyImpacted: impacts.filter((impact) => impact.impactLevel === "DIRECT_IMPACT").length,
      possiblyImpacted: impacts.filter((impact) => impact.impactLevel === "POSSIBLE_IMPACT").length,
      noKnownImpact: impacts.filter((impact) => impact.impactLevel === "NO_KNOWN_IMPACT").length,
    },
    impacts,
    diagnostics: createCompatibilityDiagnostics(compatibilityReport, validatedConsumers),
  };
}

export type {
  AffectedOperation,
  ConsumerDependency,
  ConsumerImpact,
  ConsumerImpactDetail,
  ConsumerImpactDiagnostic,
  ConsumerImpactLevel,
  ConsumerImpactReport,
  ConsumerManifest,
  ConsumerRequestParameter,
  ConsumerType,
  ParameterLocation,
} from "./types";
export {
  validateConsumerManifest,
  validateConsumerManifests,
} from "./consumerManifestSchema";
export { consumerManifestSchema, consumerDependencySchema } from "./consumerManifestSchema";
export { ConsumerManifestValidationError } from "./types";
export { CONSUMER_TYPES } from "./types";
