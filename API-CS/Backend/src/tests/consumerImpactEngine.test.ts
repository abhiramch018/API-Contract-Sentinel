import { describe, expect, it } from "vitest";
import {
  analyzeConsumerImpact,
  consumerManifestSchema,
  ConsumerManifestValidationError,
  validateConsumerManifest,
  validateConsumerManifests,
} from "../services/consumer-impact/consumerImpactEngine";
import type {
  CompatibilityFinding,
  CompatibilityReport,
} from "../services/compatibility/types";
import type {
  ConsumerDependency,
  ConsumerManifest,
} from "../services/consumer-impact/types";
import { compareApiContracts } from "../services/compatibility/compatibilityEngine";

function consumer(
  consumerId: string,
  dependencies: ConsumerDependency[],
  additions: Partial<ConsumerManifest> = {},
): ConsumerManifest {
  return {
    consumerId,
    name: `${consumerId} application`,
    type: "FRONTEND",
    dependencies,
    ...additions,
  };
}

function dependency(
  additions: Partial<ConsumerDependency> = {},
): ConsumerDependency {
  return {
    method: "get",
    path: "/api/users",
    ...additions,
  };
}

function finding(
  code: CompatibilityFinding["code"],
  additions: Partial<CompatibilityFinding> = {},
): CompatibilityFinding {
  return {
    id: `stable-${code}`,
    code,
    severity: "BREAKING",
    path: "/api/users",
    method: "get",
    location: "response",
    description: `Compatibility rule ${code}.`,
    ...additions,
  };
}

function report(findings: CompatibilityFinding[] = []): CompatibilityReport {
  return {
    summary: {
      totalFindings: findings.length,
      breakingChanges: findings.filter((item) => item.severity === "BREAKING").length,
      nonBreakingChanges: findings.filter((item) => item.severity === "NON_BREAKING").length,
    },
    findings,
    diagnostics: [],
  };
}

function impactFor(
  compatibilityReport: CompatibilityReport,
  manifest: ConsumerManifest,
) {
  return analyzeConsumerImpact(compatibilityReport, [manifest]).impacts[0];
}

describe("consumer manifest validation", () => {
  it("validates and normalizes a consumer manifest", () => {
    const manifest = validateConsumerManifest({
      consumerId: "frontend-web",
      name: "Customer Web Application",
      type: "FRONTEND",
      description: "Customer-facing site",
      dependencies: [
        {
          method: "GET",
          path: "/api/users/{id}",
          requestParameters: [{ name: "id", in: "path" }],
          requestBodyProperties: ["profile.name"],
          responseProperties: ["id", "profile.email"],
          responseStatusCode: "200",
          mediaType: "application/json",
        },
      ],
    });

    expect(manifest.dependencies[0]).toMatchObject({
      method: "get",
      path: "/api/users/{id}",
      responseProperties: ["id", "profile.email"],
    });
  });

  it("rejects invalid consumer types", () => {
    expect(() =>
      consumerManifestSchema.parse({
        consumerId: "consumer",
        name: "Consumer",
        type: "UNKNOWN",
        dependencies: [],
      }),
    ).toThrow();
  });

  it("rejects invalid HTTP methods", () => {
    expect(() =>
      validateConsumerManifest({
        consumerId: "consumer",
        name: "Consumer",
        type: "BACKEND",
        dependencies: [{ method: "FETCH", path: "/api/users" }],
      }),
    ).toThrow(ConsumerManifestValidationError);
  });

  it("rejects missing consumer IDs and empty dependency paths", () => {
    expect(() =>
      validateConsumerManifest({
        name: "Consumer",
        type: "BACKEND",
        dependencies: [{ method: "GET", path: " " }],
      }),
    ).toThrow(ConsumerManifestValidationError);
  });

  it("rejects duplicate consumer IDs", () => {
    expect(() =>
      validateConsumerManifests([
        { consumerId: "same", name: "First", type: "MOBILE", dependencies: [] },
        { consumerId: "same", name: "Second", type: "BACKEND", dependencies: [] },
      ]),
    ).toThrowError(
      expect.objectContaining({
        issues: [expect.objectContaining({ code: "DUPLICATE_CONSUMER_ID" })],
      }),
    );
  });

  it("rejects duplicate dependency declarations and duplicate parameter usage", () => {
    expect(() =>
      validateConsumerManifest({
        consumerId: "consumer",
        name: "Consumer",
        type: "FRONTEND",
        dependencies: [
          { method: "GET", path: "/api/users" },
          { method: "get", path: "/api/users" },
        ],
      }),
    ).toThrow(ConsumerManifestValidationError);

    expect(() =>
      validateConsumerManifest({
        consumerId: "consumer",
        name: "Consumer",
        type: "FRONTEND",
        dependencies: [
          {
            method: "GET",
            path: "/api/users",
            requestParameters: [
              { name: "X-Token", in: "header" },
              { name: "x-token", in: "header" },
            ],
          },
        ],
      }),
    ).toThrow(ConsumerManifestValidationError);
  });
});

describe("analyzeConsumerImpact", () => {
  it("marks a consumer of a removed path as directly impacted", () => {
    const impact = impactFor(
      report([finding("PATH_REMOVED", { method: undefined, location: "path" })]),
      consumer("web", [dependency({ method: "post", path: "/api/users" })]),
    );

    expect(impact).toMatchObject({
      impactLevel: "DIRECT_IMPACT",
      findingIds: ["stable-PATH_REMOVED"],
      affectedOperations: [{ method: "POST", path: "/api/users" }],
    });
  });

  it("marks only consumers of the removed operation as directly impacted", () => {
    const compatibilityReport = report([
      finding("OPERATION_REMOVED", { location: "operation" }),
    ]);
    const result = analyzeConsumerImpact(compatibilityReport, [
      consumer("web", [dependency()]),
      consumer("service", [dependency({ method: "post" })]),
    ]);

    expect(result.impacts.map(({ consumerId, impactLevel }) => [consumerId, impactLevel])).toEqual([
      ["service", "NO_KNOWN_IMPACT"],
      ["web", "DIRECT_IMPACT"],
    ]);
  });

  it("matches a removed response property using explicit property paths", () => {
    const impact = impactFor(
      report([
        finding("RESPONSE_PROPERTY_REMOVED", {
          propertyPath: "email",
          responseStatusCode: "200",
          mediaType: "application/json",
        }),
      ]),
      consumer("web", [
        dependency({
          responseProperties: ["id", "email"],
          responseStatusCode: "200",
          mediaType: "application/json",
        }),
      ]),
    );

    expect(impact).toMatchObject({
      impactLevel: "DIRECT_IMPACT",
      affectedDetails: [{ propertyPath: "email", responseStatusCode: "200" }],
    });
    expect(impact?.explanations[0]).toContain("response property 'email'");
  });

  it("matches nested response property paths and parent-object usage", () => {
    const compatibilityReport = report([
      finding("RESPONSE_PROPERTY_REMOVED", {
        propertyPath: "profile.address.city",
        responseStatusCode: "200",
      }),
    ]);
    const exact = impactFor(
      compatibilityReport,
      consumer("exact", [
        dependency({
          responseProperties: ["profile.address.city"],
          responseStatusCode: "200",
        }),
      ]),
    );
    const parent = impactFor(
      compatibilityReport,
      consumer("parent", [
        dependency({ responseProperties: ["profile"], responseStatusCode: "200" }),
      ]),
    );

    expect(exact?.impactLevel).toBe("DIRECT_IMPACT");
    expect(parent?.impactLevel).toBe("DIRECT_IMPACT");
  });

  it("maps incompatible response property types to explicit consumers", () => {
    const impact = impactFor(
      report([
        finding("RESPONSE_PROPERTY_TYPE_CHANGED", {
          propertyPath: "id",
          oldValue: "string",
          newValue: "integer",
        }),
      ]),
      consumer("web", [dependency({ responseProperties: ["id"] })]),
    );

    expect(impact?.impactLevel).toBe("DIRECT_IMPACT");
    expect(impact?.findingIds).toEqual(["stable-RESPONSE_PROPERTY_TYPE_CHANGED"]);
  });

  it("maps newly required request parameters by name and location", () => {
    const impact = impactFor(
      report([
        finding("REQUIRED_PARAMETER_ADDED", {
          location: "request-parameter",
          parameterName: "tenant",
          parameterIn: "header",
        }),
      ]),
      consumer("web", [
        dependency({
          requestParameters: [{ name: "tenant", in: "header" }],
        }),
      ]),
    );

    expect(impact?.impactLevel).toBe("DIRECT_IMPACT");
  });

  it("maps an existing request parameter becoming required", () => {
    const impact = impactFor(
      report([
        finding("REQUEST_PARAMETER_REQUIRED", {
          location: "request-parameter",
          parameterName: "tenant",
          parameterIn: "query",
        }),
      ]),
      consumer("web", [
        dependency({
          requestParameters: [{ name: "tenant", in: "query" }],
        }),
      ]),
    );

    expect(impact?.impactLevel).toBe("DIRECT_IMPACT");
  });

  it("classifies request-body requiredness as direct or possible based on manifest detail", () => {
    const compatibilityReport = report([
      finding("REQUEST_BODY_REQUIRED", { location: "request-body" }),
    ]);
    const direct = impactFor(
      compatibilityReport,
      consumer("body-user", [dependency({ requestBodyProperties: ["name"] })]),
    );
    const uncertain = impactFor(
      compatibilityReport,
      consumer("unknown-body", [dependency()]),
    );

    expect(direct?.impactLevel).toBe("DIRECT_IMPACT");
    expect(uncertain?.impactLevel).toBe("POSSIBLE_IMPACT");
  });

  it("maps newly required request body properties", () => {
    const impact = impactFor(
      report([
        finding("REQUIRED_REQUEST_PROPERTY_ADDED", {
          location: "request-body",
          propertyPath: "profile.email",
          mediaType: "application/json",
        }),
      ]),
      consumer("web", [
        dependency({
          requestBodyProperties: ["profile.email", "name"],
          mediaType: "application/json",
        }),
      ]),
    );

    expect(impact?.impactLevel).toBe("DIRECT_IMPACT");
  });

  it("does not create impacts for optional parameter additions absent from the report", () => {
    const impact = impactFor(report(), consumer("web", [dependency()]));

    expect(impact?.impactLevel).toBe("NO_KNOWN_IMPACT");
    expect(impact?.findingIds).toEqual([]);
  });

  it("does not match consumers of another operation or another response property", () => {
    const compatibilityReport = report([
      finding("RESPONSE_PROPERTY_REMOVED", { propertyPath: "email" }),
    ]);
    const result = analyzeConsumerImpact(compatibilityReport, [
      consumer("other-operation", [dependency({ path: "/api/orders" })]),
      consumer("other-property", [dependency({ responseProperties: ["id"] })]),
    ]);

    expect(result.impacts.every((impact) => impact.impactLevel === "NO_KNOWN_IMPACT")).toBe(true);
  });

  it("reports possible impact when property-level usage is missing", () => {
    const impact = impactFor(
      report([
        finding("RESPONSE_PROPERTY_REMOVED", { propertyPath: "email" }),
      ]),
      consumer("web", [dependency()]),
    );

    expect(impact?.impactLevel).toBe("POSSIBLE_IMPACT");
    expect(impact?.findingIds).toEqual(["stable-RESPONSE_PROPERTY_REMOVED"]);
  });

  it("aggregates multiple findings into one impact record per consumer", () => {
    const compatibilityReport = report([
      finding("OPERATION_REMOVED", { id: "operation-removed", location: "operation" }),
      finding("RESPONSE_PROPERTY_REMOVED", {
        id: "email-removed",
        propertyPath: "email",
      }),
    ]);
    const result = analyzeConsumerImpact(compatibilityReport, [
      consumer("web", [dependency({ responseProperties: ["email"] })]),
    ]);

    expect(result.impacts).toHaveLength(1);
    expect(result.impacts[0].findingIds).toEqual(["email-removed", "operation-removed"]);
  });

  it("does not duplicate a finding when multiple declarations match it", () => {
    const compatibilityReport = report([
      finding("RESPONSE_PROPERTY_REMOVED", {
        propertyPath: "email",
        responseStatusCode: "200",
        mediaType: "application/json",
      }),
    ]);
    const result = analyzeConsumerImpact(compatibilityReport, [
      consumer("web", [
        dependency({
          responseProperties: ["email"],
          responseStatusCode: "200",
          mediaType: "application/json",
        }),
        dependency({
          responseProperties: ["email"],
          responseStatusCode: "200",
          mediaType: "application/*",
        }),
      ]),
    ]);

    expect(result.impacts).toHaveLength(1);
    expect(result.impacts[0].findingIds).toEqual(["stable-RESPONSE_PROPERTY_REMOVED"]);
  });

  it("uses response status and media selectors when they are available", () => {
    const compatibilityReport = report([
      finding("RESPONSE_MEDIA_TYPE_REMOVED", {
        responseStatusCode: "404",
        mediaType: "application/json",
      }),
    ]);
    const direct = impactFor(
      compatibilityReport,
      consumer("direct", [
        dependency({
          responseStatusCode: "404",
          mediaType: "application/json",
        }),
      ]),
    );
    const mismatch = impactFor(
      compatibilityReport,
      consumer("mismatch", [
        dependency({
          responseStatusCode: "200",
          mediaType: "application/json",
        }),
      ]),
    );
    const missingMedia = impactFor(
      compatibilityReport,
      consumer("uncertain", [dependency({ responseStatusCode: "404" })]),
    );

    expect(direct?.impactLevel).toBe("DIRECT_IMPACT");
    expect(mismatch?.impactLevel).toBe("NO_KNOWN_IMPACT");
    expect(missingMedia?.impactLevel).toBe("POSSIBLE_IMPACT");
  });

  it("matches a removed response status against a declared response status", () => {
    const impact = impactFor(
      report([
        finding("RESPONSE_REMOVED", {
          responseStatusCode: "404",
          location: "response",
        }),
      ]),
      consumer("web", [dependency({ responseStatusCode: "404" })]),
    );

    expect(impact?.impactLevel).toBe("DIRECT_IMPACT");
  });

  it("surfaces compatibility diagnostics without converting them into findings", () => {
    const compatibilityReport: CompatibilityReport = {
      ...report(),
      diagnostics: [
        {
          id: "diagnostic-id",
          code: "UNSUPPORTED_SCHEMA_CONSTRUCT",
          path: "/api/users",
          method: "get",
          message: "oneOf requires manual review",
        },
      ],
    };
    const result = analyzeConsumerImpact(compatibilityReport, [
      consumer("web", [dependency()]),
    ]);

    expect(result.impacts[0].impactLevel).toBe("NO_KNOWN_IMPACT");
    expect(result.diagnostics).toMatchObject([
      {
        compatibilityDiagnosticId: "diagnostic-id",
        affectedConsumerIds: ["web"],
        message: expect.stringContaining("may still be impacted"),
      },
    ]);
  });

  it("reports accurate summary counts for different consumer dependencies", () => {
    const result = analyzeConsumerImpact(
      report([finding("OPERATION_REMOVED", { location: "operation" })]),
      [
        consumer("direct", [dependency()]),
        consumer("unrelated", [dependency({ path: "/api/orders" })]),
        consumer("empty", []),
      ],
    );

    expect(result.summary).toEqual({
      totalConsumers: 3,
      directlyImpacted: 1,
      possiblyImpacted: 0,
      noKnownImpact: 2,
    });
  });

  it("sorts impacts and findings deterministically", () => {
    const result = analyzeConsumerImpact(
      report([
        finding("RESPONSE_PROPERTY_REMOVED", { id: "z", propertyPath: "z" }),
        finding("RESPONSE_PROPERTY_REMOVED", { id: "a", propertyPath: "a" }),
      ]),
      [
        consumer("z-consumer", [dependency({ responseProperties: ["z"] })]),
        consumer("a-consumer", [dependency({ responseProperties: ["a"] })]),
      ],
    );

    expect(result.impacts.map((impact) => impact.consumerId)).toEqual([
      "a-consumer",
      "z-consumer",
    ]);
    expect(result.impacts[0].findingIds).toEqual(["a"]);
  });

  it("returns identical reports for repeated executions", () => {
    const compatibilityReport = report([
      finding("RESPONSE_PROPERTY_REMOVED", { propertyPath: "email" }),
    ]);
    const manifests = [
      consumer("web", [dependency({ responseProperties: ["email"] })]),
    ];

    expect(analyzeConsumerImpact(compatibilityReport, manifests)).toEqual(
      analyzeConsumerImpact(compatibilityReport, manifests),
    );
  });

  it("does not mutate the compatibility report or manifests", () => {
    const compatibilityReport = report([
      finding("RESPONSE_PROPERTY_REMOVED", { propertyPath: "email" }),
    ]);
    const manifests = [
      consumer("web", [
        dependency({
          method: "get",
          responseProperties: ["email"],
        }),
      ]),
    ];
    const reportSnapshot = JSON.stringify(compatibilityReport);
    const manifestsSnapshot = JSON.stringify(manifests);

    analyzeConsumerImpact(compatibilityReport, manifests);

    expect(JSON.stringify(compatibilityReport)).toBe(reportSnapshot);
    expect(JSON.stringify(manifests)).toBe(manifestsSnapshot);
  });

  it("handles empty consumer lists", () => {
    expect(analyzeConsumerImpact(report([finding("PATH_REMOVED")]), []).summary).toEqual({
      totalConsumers: 0,
      directlyImpacted: 0,
      possiblyImpacted: 0,
      noKnownImpact: 0,
    });
  });

  it("returns no known impact for each consumer when there are no findings", () => {
    const result = analyzeConsumerImpact(report(), [
      consumer("web", [dependency()]),
      consumer("worker", []),
    ]);

    expect(result.summary).toEqual({
      totalConsumers: 2,
      directlyImpacted: 0,
      possiblyImpacted: 0,
      noKnownImpact: 2,
    });
  });

  it("uses real compatibility finding IDs without changing them", () => {
    const oldDocument = {
      openapi: "3.1.0",
      info: { title: "Test", version: "1" },
      paths: {
        "/api/users": {
          get: {
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: { email: { type: "string" } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    const newDocument = {
      openapi: "3.1.0",
      info: { title: "Test", version: "1" },
      paths: {
        "/api/users": {
          get: {
            responses: {
              "200": {
                description: "OK",
                content: {
                  "application/json": {
                    schema: { type: "object", properties: {} },
                  },
                },
              },
            },
          },
        },
      },
    };
    const compatibilityReport = compareApiContracts(oldDocument, newDocument);
    const impact = impactFor(
      compatibilityReport,
      consumer("web", [dependency({ responseProperties: ["email"] })]),
    );

    expect(impact?.findingIds).toEqual(compatibilityReport.findings.map((item) => item.id));
  });
});
