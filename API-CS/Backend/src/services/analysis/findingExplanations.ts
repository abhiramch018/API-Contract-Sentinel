import type {
  CompatibilityFinding,
  CompatibilityRuleCode,
} from "../compatibility/types";

export interface FindingExplanation {
  findingId: string;
  problemSummary: string;
  changeLocation: {
    method?: string;
    endpoint?: string;
    openApiPath?: string;
    jsonPointer?: string;
    oldJsonPointer?: string;
    newJsonPointer?: string;
    approximate?: boolean;
    schema?: string;
    property?: string;
    parameterName?: string;
    parameterIn?: string;
    responseStatusCode?: string;
    mediaType?: string;
  };
  before: { available: boolean; value?: unknown };
  after: { available: boolean; value?: unknown };
  whyItMatters: string;
  potentialImpact: string;
  recommendedAction: string;
  ruleReference: {
    id: CompatibilityRuleCode;
    classification: CompatibilityFinding["severity"];
  };
}

interface RuleExplanationTemplate {
  summary: string;
  whyItMatters: string;
  potentialImpact: (finding: CompatibilityFinding) => string;
  recommendedAction: (finding: CompatibilityFinding) => string;
}

function operationLabel(finding: CompatibilityFinding): string {
  if (finding.method && finding.path) {
    return `${finding.method.toUpperCase()} ${finding.path}`;
  }
  return finding.path ? `path '${finding.path}'` : "the affected operation";
}

function parameterLabel(finding: CompatibilityFinding): string {
  if (finding.parameterName && finding.parameterIn) {
    return `${finding.parameterIn} parameter '${finding.parameterName}'`;
  }
  if (finding.parameterName) return `parameter '${finding.parameterName}'`;
  if (finding.parameterIn) return `${finding.parameterIn} parameter`;
  return "the affected request parameter";
}

function propertyLabel(finding: CompatibilityFinding): string {
  return finding.propertyPath
    ? `property '${finding.propertyPath}'`
    : "the affected property";
}

const ruleExplanations: Readonly<Record<CompatibilityRuleCode, RuleExplanationTemplate>> = {
  PATH_REMOVED: {
    summary: "An API path present in the old contract is absent from the new contract.",
    whyItMatters: "The new contract no longer declares this path, so callers cannot rely on it as a supported API path.",
    potentialImpact: (finding) => `Consumers that call ${operationLabel(finding)} may need to change their integration. The consumer impact report lists declared dependencies it could match.`,
    recommendedAction: (finding) => `If this path must remain compatible, restore '${finding.path || "the removed path"}' or publish a replacement path and update its declared consumers. No replacement path is recorded in this finding.`,
  },
  OPERATION_REMOVED: {
    summary: "An HTTP operation present on this path in the old contract is absent from the new contract.",
    whyItMatters: "The path may still exist, but the new contract no longer declares this HTTP method for it.",
    potentialImpact: (finding) => `Consumers that call ${operationLabel(finding)} may need to change their integration. The consumer impact report lists declared dependencies it could match.`,
    recommendedAction: (finding) => `If callers must remain compatible, restore the ${finding.method?.toUpperCase() ?? "removed"} operation or document a replacement operation and update affected consumers. No replacement is recorded in this finding.`,
  },
  REQUEST_PARAMETER_REQUIRED: {
    summary: "An existing request parameter changed from optional to required.",
    whyItMatters: "Requests that omit this parameter no longer conform to the updated request contract.",
    potentialImpact: (finding) => `Callers of ${operationLabel(finding)} must account for the newly required ${parameterLabel(finding)}.`,
    recommendedAction: (finding) => `Update callers of ${operationLabel(finding)} to supply ${parameterLabel(finding)}. If callers cannot be updated together, keep the parameter optional until they are ready.`,
  },
  REQUIRED_PARAMETER_ADDED: {
    summary: "A new required request parameter was added.",
    whyItMatters: "The updated operation requires an input that was not declared in the old contract.",
    potentialImpact: (finding) => `Callers of ${operationLabel(finding)} must account for the new ${parameterLabel(finding)}.`,
    recommendedAction: (finding) => `Update callers of ${operationLabel(finding)} to supply the new ${parameterLabel(finding)}. If that cannot be coordinated, consider making it optional during the compatibility period.`,
  },
  REQUEST_BODY_REQUIRED: {
    summary: "The request body is now required for this operation.",
    whyItMatters: "A request without a body no longer conforms to the updated operation contract.",
    potentialImpact: (finding) => `Callers of ${operationLabel(finding)} must provide a request body when invoking this operation.`,
    recommendedAction: (finding) => `Update callers of ${operationLabel(finding)} to send a body matching the updated request schema. If existing callers cannot be updated together, retain optional body semantics until they are ready.`,
  },
  REQUIRED_REQUEST_PROPERTY_ADDED: {
    summary: "A request-body property was added or changed to required.",
    whyItMatters: "Requests that omit this property no longer satisfy the updated request schema.",
    potentialImpact: (finding) => `Callers that submit a body to ${operationLabel(finding)} must account for ${propertyLabel(finding)}${finding.mediaType ? ` in '${finding.mediaType}'` : ""}.`,
    recommendedAction: (finding) => `Update request builders for ${operationLabel(finding)} to include ${propertyLabel(finding)} with a value that satisfies its schema. If callers cannot be coordinated, keep the property optional until they are ready.`,
  },
  RESPONSE_PROPERTY_REMOVED: {
    summary: "A response property declared in the old contract is absent from the new response schema.",
    whyItMatters: "The updated contract no longer guarantees this property in the described response.",
    potentialImpact: (finding) => `Consumers that read ${propertyLabel(finding)} from ${operationLabel(finding)}${finding.responseStatusCode ? ` (${finding.responseStatusCode})` : ""} can no longer rely on that property being present.`,
    recommendedAction: (finding) => `Update consumers of ${operationLabel(finding)} so they do not depend on ${propertyLabel(finding)}, or retain the property in the response contract for compatibility.`,
  },
  RESPONSE_PROPERTY_TYPE_CHANGED: {
    summary: "A response property changed to an incompatible schema type.",
    whyItMatters: "The updated output type is not compatible with the type recorded in the previous contract.",
    potentialImpact: (finding) => `Consumers that deserialize or process ${propertyLabel(finding)} from ${operationLabel(finding)} must account for the changed type.`,
    recommendedAction: (finding) => `Update response models and consumers of ${propertyLabel(finding)} to accept the new type${typeof finding.newValue === "string" ? ` '${finding.newValue}'` : ""}, or preserve the previous type in the response contract.`,
  },
  RESPONSE_REMOVED: {
    summary: "A response status declared in the old contract is absent from the new contract.",
    whyItMatters: "The updated operation no longer documents this response status as a possible result.",
    potentialImpact: (finding) => `Consumers of ${operationLabel(finding)} that handle response status '${finding.responseStatusCode ?? "the removed status"}' may need to revise their response handling.`,
    recommendedAction: (finding) => `Review consumers of ${operationLabel(finding)} that select '${finding.responseStatusCode ?? "the removed status"}'; update them to handle the response statuses in the new contract or restore this response if it remains supported.`,
  },
  RESPONSE_MEDIA_TYPE_REMOVED: {
    summary: "A response media type declared in the old contract is absent for this response status in the new contract.",
    whyItMatters: "The updated contract no longer declares this representation for the selected response status.",
    potentialImpact: (finding) => `Consumers of ${operationLabel(finding)} that expect '${finding.mediaType ?? "the removed media type"}' for status '${finding.responseStatusCode ?? "the affected status"}' may need to revise representation handling.`,
    recommendedAction: (finding) => `Review the new response media types for ${operationLabel(finding)} and update consumer negotiation or decoding to match. Restore '${finding.mediaType ?? "the removed media type"}' if it must remain supported.`,
  },
};

function findingValue(finding: CompatibilityFinding, side: "oldValue" | "newValue") {
  return Object.hasOwn(finding, side) && finding[side] !== undefined
    ? { available: true, value: finding[side] }
    : { available: false };
}

function createExplanation(finding: CompatibilityFinding): FindingExplanation {
  const template = ruleExplanations[finding.code];
  const changeLocation: FindingExplanation["changeLocation"] = {};
  if (finding.method) changeLocation.method = finding.method.toUpperCase();
  if (finding.path) {
    changeLocation.endpoint = finding.method
      ? `${finding.method.toUpperCase()} ${finding.path}`
      : finding.path;
    changeLocation.openApiPath = finding.path;
    const oldPointer = finding.sourceLocation?.oldJsonPointer;
    const newPointer = finding.sourceLocation?.newJsonPointer;
    if (oldPointer) changeLocation.oldJsonPointer = oldPointer;
    if (newPointer) changeLocation.newJsonPointer = newPointer;
    if (newPointer || oldPointer) changeLocation.jsonPointer = newPointer ?? oldPointer;
    else changeLocation.approximate = true;
  }
  if (finding.code === "REQUIRED_REQUEST_PROPERTY_ADDED") {
    changeLocation.schema = finding.location === "request-parameter"
      ? "Request parameter schema"
      : "Request body schema";
  } else if (
    finding.code === "RESPONSE_PROPERTY_REMOVED" ||
    finding.code === "RESPONSE_PROPERTY_TYPE_CHANGED"
  ) {
    changeLocation.schema = "Response schema";
  }
  if (finding.propertyPath && finding.propertyPath !== "$") {
    changeLocation.property = finding.propertyPath;
  }
  if (finding.parameterName) changeLocation.parameterName = finding.parameterName;
  if (finding.parameterIn) changeLocation.parameterIn = finding.parameterIn;
  if (finding.responseStatusCode) changeLocation.responseStatusCode = finding.responseStatusCode;
  if (finding.mediaType) changeLocation.mediaType = finding.mediaType;

  return {
    findingId: finding.id,
    problemSummary: finding.description.trim() || template.summary,
    changeLocation,
    before: findingValue(finding, "oldValue"),
    after: findingValue(finding, "newValue"),
    whyItMatters: template.whyItMatters,
    potentialImpact: template.potentialImpact(finding),
    recommendedAction: template.recommendedAction(finding),
    ruleReference: {
      id: finding.code,
      classification: finding.severity,
    },
  };
}

export function buildFindingExplanations(
  findings: readonly CompatibilityFinding[],
): FindingExplanation[] {
  return findings.map(createExplanation);
}
