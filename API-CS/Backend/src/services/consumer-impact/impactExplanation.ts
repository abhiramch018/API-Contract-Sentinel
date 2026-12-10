import type { CompatibilityFinding } from "../compatibility/types";
import { propertyPathsOverlap } from "./dependencyMatcher";
import { compareText } from "./impactUtils";
import type { ConsumerDependency, ConsumerImpactLevel } from "./types";

function operationName(dependency: ConsumerDependency): string {
  return `${dependency.method.toUpperCase()} ${dependency.path}`;
}

function matchedParameter(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
): string | undefined {
  if (!finding.parameterName || !finding.parameterIn) return undefined;
  return dependency.requestParameters?.find((parameter) => {
    const sameName =
      parameter.in === "header"
        ? parameter.name.toLowerCase() === finding.parameterName?.toLowerCase()
        : parameter.name === finding.parameterName;
    return sameName && parameter.in === finding.parameterIn?.toLowerCase();
  })?.name;
}

function matchedProperty(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
  field: "requestBodyProperties" | "responseProperties",
): string | undefined {
  const changedPath = finding.propertyPath;
  if (!changedPath) return undefined;
  return dependency[field]
    ?.slice()
    .sort(compareText)
    .find((propertyPath) => propertyPathsOverlap(propertyPath, changedPath));
}

function propertyUsageDescription(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
  field: "requestBodyProperties" | "responseProperties",
): string {
  const affectedPath = finding.propertyPath ?? "unknown";
  const declaredPath = matchedProperty(finding, dependency, field);
  if (!declaredPath || declaredPath === affectedPath) return `property '${affectedPath}'`;
  return `property '${declaredPath}' (including affected nested property '${affectedPath}')`;
}

function possibleExplanation(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
): string {
  const operation = operationName(dependency);
  if (
    finding.code === "REQUEST_PARAMETER_REQUIRED" ||
    finding.code === "REQUIRED_PARAMETER_ADDED"
  ) {
    return `This consumer depends on ${operation}, but its request-parameter usage is not declared, so impact is uncertain.`;
  }
  if (finding.code === "REQUEST_BODY_REQUIRED") {
    return `This consumer depends on ${operation}, but its request-body usage is not sufficiently detailed to determine impact.`;
  }
  if (finding.code === "REQUIRED_REQUEST_PROPERTY_ADDED") {
    return `This consumer depends on ${operation}, but its request property usage is not sufficiently detailed to determine impact.`;
  }
  if (
    finding.code === "RESPONSE_PROPERTY_REMOVED" ||
    finding.code === "RESPONSE_PROPERTY_TYPE_CHANGED"
  ) {
    return `This consumer depends on ${operation}, but its response property, status, or media-type usage is not sufficiently detailed to determine impact.`;
  }
  if (finding.code === "RESPONSE_REMOVED" || finding.code === "RESPONSE_MEDIA_TYPE_REMOVED") {
    return `This consumer depends on ${operation}, but its response status or media-type usage is not sufficiently detailed to determine impact.`;
  }
  return `This consumer depends on ${operation}, and the finding may affect that operation.`;
}

export function explainFindingImpact(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
  impactLevel: ConsumerImpactLevel,
): string {
  if (impactLevel === "POSSIBLE_IMPACT") return possibleExplanation(finding, dependency);

  const operation = operationName(dependency);
  if (finding.code === "PATH_REMOVED") {
    return `This consumer declares a dependency on path '${finding.path}', which was removed.`;
  }
  if (finding.code === "OPERATION_REMOVED") {
    return `This consumer depends on ${operation}, and that operation was removed.`;
  }
  if (
    finding.code === "REQUEST_PARAMETER_REQUIRED" ||
    finding.code === "REQUIRED_PARAMETER_ADDED"
  ) {
    const parameterName = matchedParameter(finding, dependency) ?? finding.parameterName ?? "unknown";
    const location = finding.parameterIn ?? "request";
    return `This consumer declares use of ${location} parameter '${parameterName}' on ${operation}; it is now required.`;
  }
  if (finding.code === "REQUEST_BODY_REQUIRED") {
    return `This consumer declares request-body usage for ${operation}, whose request body is now required.`;
  }
  if (finding.code === "REQUIRED_REQUEST_PROPERTY_ADDED") {
    const propertyDescription = propertyUsageDescription(
      finding,
      dependency,
      "requestBodyProperties",
    );
    return `This consumer declares use of request ${propertyDescription} on ${operation}, and the affected property is now required.`;
  }
  if (finding.code === "RESPONSE_PROPERTY_REMOVED") {
    const propertyDescription = propertyUsageDescription(finding, dependency, "responseProperties");
    return `This consumer declares use of response ${propertyDescription} on ${operation}, and the affected property was removed.`;
  }
  if (finding.code === "RESPONSE_PROPERTY_TYPE_CHANGED") {
    const propertyDescription = propertyUsageDescription(finding, dependency, "responseProperties");
    return `This consumer declares use of response ${propertyDescription} on ${operation}, and its type changed incompatibly.`;
  }
  if (finding.code === "RESPONSE_REMOVED") {
    return `This consumer's status selector '${dependency.responseStatusCode}' on ${operation} includes removed response status '${finding.responseStatusCode}'.`;
  }
  if (finding.code === "RESPONSE_MEDIA_TYPE_REMOVED") {
    return `This consumer's media-type selector '${dependency.mediaType}' on ${operation} includes removed media type '${finding.mediaType}' for status '${finding.responseStatusCode}'.`;
  }
  return `This consumer declares a dependency on ${operation}, which is affected by the compatibility finding.`;
}
