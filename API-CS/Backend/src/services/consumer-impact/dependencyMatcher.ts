import type { CompatibilityFinding } from "../compatibility/types";
import type { ConsumerDependency, ConsumerImpactLevel } from "./types";

type MatchResult = ConsumerImpactLevel | undefined;

function isPathAncestor(parent: string, child: string): boolean {
  return child.startsWith(`${parent}.`) || child.startsWith(`${parent}[`);
}

export function propertyPathsOverlap(left: string, right: string): boolean {
  return left === right || isPathAncestor(left, right) || isPathAncestor(right, left);
}

function requestParameterMatches(
  dependency: ConsumerDependency,
  parameterName: string,
  parameterLocation: string,
): boolean {
  return (dependency.requestParameters ?? []).some((parameter) => {
    const sameName =
      parameter.in === "header"
        ? parameter.name.toLowerCase() === parameterName.toLowerCase()
        : parameter.name === parameterName;
    return sameName && parameter.in === parameterLocation.toLowerCase();
  });
}

function selectorCovers(selector: string, value: string): boolean {
  if (selector === value || selector === "*/*") return true;
  const [selectorMajor, selectorMinor] = selector.split("/");
  const [valueMajor, valueMinor] = value.split("/");
  return (
    selectorMajor !== undefined &&
    selectorMinor !== undefined &&
    valueMajor !== undefined &&
    valueMinor !== undefined &&
    (selectorMajor === "*" || selectorMajor === valueMajor) &&
    (selectorMinor === "*" || selectorMinor === valueMinor)
  );
}

function mediaSelectorMatch(
  findingMediaType: string,
  dependencyMediaType: string,
): "DIRECT" | "POSSIBLE" | undefined {
  const findingMedia = findingMediaType.toLowerCase();
  const dependencyMedia = dependencyMediaType.toLowerCase();
  if (findingMedia === dependencyMedia) return "DIRECT";
  if (selectorCovers(dependencyMedia, findingMedia)) return "DIRECT";
  if (selectorCovers(findingMedia, dependencyMedia)) return "POSSIBLE";
  return undefined;
}

function normalizeStatus(status: string): string {
  return status.toLowerCase() === "default" ? "default" : status.toUpperCase();
}

function statusSelectorCovers(selector: string, value: string): boolean {
  if (selector === value) return true;
  return (
    /^[1-5]XX$/.test(selector) &&
    /^[1-5]\d\d$/.test(value) &&
    selector[0] === value[0]
  );
}

function statusSelectorMatch(
  findingStatus: string,
  dependencyStatus: string,
): "DIRECT" | "POSSIBLE" | undefined {
  const finding = normalizeStatus(findingStatus);
  const dependency = normalizeStatus(dependencyStatus);
  if (finding === dependency) return "DIRECT";

  if (finding === "default" || dependency === "default") return "POSSIBLE";
  if (statusSelectorCovers(dependency, finding)) return "DIRECT";
  if (statusSelectorCovers(finding, dependency)) return "POSSIBLE";
  return undefined;
}

function combineSelectorMatches(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
): ConsumerImpactLevel | undefined {
  let possible = false;

  if (finding.responseStatusCode) {
    if (!dependency.responseStatusCode) {
      possible = true;
    } else {
      const statusMatch = statusSelectorMatch(
        finding.responseStatusCode,
        dependency.responseStatusCode,
      );
      if (!statusMatch) return undefined;
      if (statusMatch === "POSSIBLE") possible = true;
    }
  }

  if (finding.mediaType) {
    if (!dependency.mediaType) {
      possible = true;
    } else {
      const mediaMatch = mediaSelectorMatch(finding.mediaType, dependency.mediaType);
      if (!mediaMatch) return undefined;
      if (mediaMatch === "POSSIBLE") possible = true;
    }
  }

  return possible ? "POSSIBLE_IMPACT" : "DIRECT_IMPACT";
}

function matchRequestParameter(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
): MatchResult {
  if (!finding.parameterName || !finding.parameterIn) {
    return "POSSIBLE_IMPACT";
  }
  if (dependency.requestParameters === undefined) return "POSSIBLE_IMPACT";
  return requestParameterMatches(dependency, finding.parameterName, finding.parameterIn)
    ? "DIRECT_IMPACT"
    : undefined;
}

function matchRequestBodyProperty(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
): MatchResult {
  if (dependency.requestBodyProperties === undefined) return "POSSIBLE_IMPACT";
  const changedPath = finding.propertyPath;
  if (!changedPath) return "POSSIBLE_IMPACT";
  const propertyMatched = dependency.requestBodyProperties.some((propertyPath) =>
    propertyPathsOverlap(propertyPath, changedPath),
  );
  if (!propertyMatched) return undefined;
  if (!finding.mediaType) return "DIRECT_IMPACT";
  if (!dependency.mediaType) return "POSSIBLE_IMPACT";

  const mediaMatch = mediaSelectorMatch(finding.mediaType, dependency.mediaType);
  if (!mediaMatch) return undefined;
  return mediaMatch === "DIRECT" ? "DIRECT_IMPACT" : "POSSIBLE_IMPACT";
}

function matchResponseProperty(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
): MatchResult {
  const selectorMatch = combineSelectorMatches(finding, dependency);
  if (!selectorMatch) return undefined;
  const changedPath = finding.propertyPath;
  if (!changedPath || dependency.responseProperties === undefined) {
    return "POSSIBLE_IMPACT";
  }
  const propertyMatched = dependency.responseProperties.some((propertyPath) =>
    propertyPathsOverlap(propertyPath, changedPath),
  );
  if (!propertyMatched) return undefined;
  return selectorMatch;
}

function matchResponseSelection(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
): MatchResult {
  const selectorMatch = combineSelectorMatches(finding, dependency);
  if (!selectorMatch) return undefined;
  if (!finding.responseStatusCode || !dependency.responseStatusCode) {
    return "POSSIBLE_IMPACT";
  }
  return selectorMatch;
}

export function matchFindingToDependency(
  finding: CompatibilityFinding,
  dependency: ConsumerDependency,
): MatchResult {
  if (finding.code === "PATH_REMOVED") {
    return dependency.path === finding.path ? "DIRECT_IMPACT" : undefined;
  }
  if (dependency.path !== finding.path) return undefined;
  if (!finding.method || dependency.method !== finding.method) {
    return !finding.method && dependency.path === finding.path ? "POSSIBLE_IMPACT" : undefined;
  }

  if (finding.code === "OPERATION_REMOVED") return "DIRECT_IMPACT";
  if (finding.code === "REQUEST_PARAMETER_REQUIRED" || finding.code === "REQUIRED_PARAMETER_ADDED") {
    return matchRequestParameter(finding, dependency);
  }
  if (finding.code === "REQUEST_BODY_REQUIRED") {
    if (dependency.requestBodyProperties === undefined || dependency.requestBodyProperties.length === 0) {
      return "POSSIBLE_IMPACT";
    }
    return "DIRECT_IMPACT";
  }
  if (finding.code === "REQUIRED_REQUEST_PROPERTY_ADDED") {
    if (finding.location === "request-parameter") return "POSSIBLE_IMPACT";
    return matchRequestBodyProperty(finding, dependency);
  }
  if (finding.code === "RESPONSE_PROPERTY_REMOVED" || finding.code === "RESPONSE_PROPERTY_TYPE_CHANGED") {
    return matchResponseProperty(finding, dependency);
  }
  if (finding.code === "RESPONSE_REMOVED" || finding.code === "RESPONSE_MEDIA_TYPE_REMOVED") {
    return matchResponseSelection(finding, dependency);
  }
  return "POSSIBLE_IMPACT";
}
