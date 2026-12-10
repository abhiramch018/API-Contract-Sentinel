import type { HttpMethod } from "../compatibility/types";

export const CONSUMER_TYPES = [
  "FRONTEND",
  "MOBILE",
  "BACKEND",
  "EXTERNAL_PARTNER",
] as const;

export type ConsumerType = (typeof CONSUMER_TYPES)[number];
export type ParameterLocation = "path" | "query" | "header" | "cookie";

export interface ConsumerRequestParameter {
  name: string;
  in: ParameterLocation;
}

export interface ConsumerDependency {
  method: HttpMethod;
  path: string;
  requestParameters?: ConsumerRequestParameter[];
  requestBodyProperties?: string[];
  responseProperties?: string[];
  responseStatusCode?: string;
  mediaType?: string;
}

export interface ConsumerManifest {
  consumerId: string;
  name: string;
  type: ConsumerType;
  description?: string;
  dependencies: ConsumerDependency[];
}

export type ConsumerImpactLevel =
  | "DIRECT_IMPACT"
  | "POSSIBLE_IMPACT"
  | "NO_KNOWN_IMPACT";

export interface AffectedOperation {
  method: Uppercase<HttpMethod>;
  path: string;
}

export interface ConsumerImpactDetail {
  findingId: string;
  propertyPath?: string;
  parameterName?: string;
  parameterIn?: string;
  responseStatusCode?: string;
  mediaType?: string;
}

export interface ConsumerImpact {
  consumerId: string;
  consumerName: string;
  impactLevel: ConsumerImpactLevel;
  findingIds: string[];
  affectedOperations: AffectedOperation[];
  explanations: string[];
  affectedDetails: ConsumerImpactDetail[];
}

export interface ConsumerImpactDiagnostic {
  id: string;
  code: "COMPATIBILITY_DIAGNOSTIC_UNMAPPED";
  compatibilityDiagnosticId: string;
  message: string;
  affectedConsumerIds: string[];
}

export interface ConsumerImpactReport {
  summary: {
    totalConsumers: number;
    directlyImpacted: number;
    possiblyImpacted: number;
    noKnownImpact: number;
  };
  impacts: ConsumerImpact[];
  diagnostics: ConsumerImpactDiagnostic[];
}

export interface ConsumerManifestValidationIssue {
  path: string;
  code: string;
  message: string;
}

export class ConsumerManifestValidationError extends Error {
  constructor(public readonly issues: ConsumerManifestValidationIssue[]) {
    super("One or more consumer manifests are invalid.");
    this.name = "ConsumerManifestValidationError";
  }
}
