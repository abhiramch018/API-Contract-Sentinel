import { describe, expect, it } from "vitest";
import { compareApiContracts } from "../services/compatibility/compatibilityEngine";
import type { CompatibilityFinding, CompatibilityRuleCode } from "../services/compatibility/types";
import { buildFindingExplanations } from "../services/analysis/findingExplanations";

const ruleCases = [
  ["PATH_REMOVED", "restore"],
  ["OPERATION_REMOVED", "operation"],
  ["REQUEST_PARAMETER_REQUIRED", "parameter"],
  ["REQUIRED_PARAMETER_ADDED", "parameter"],
  ["REQUEST_BODY_REQUIRED", "request schema"],
  ["REQUIRED_REQUEST_PROPERTY_ADDED", "include"],
  ["RESPONSE_PROPERTY_REMOVED", "do not depend"],
  ["RESPONSE_PROPERTY_TYPE_CHANGED", "new type"],
  ["RESPONSE_REMOVED", "response statuses"],
  ["RESPONSE_MEDIA_TYPE_REMOVED", "media types"],
] as const satisfies readonly [CompatibilityRuleCode, string][];

function finding(
  code: CompatibilityRuleCode,
  additions: Partial<CompatibilityFinding> = {},
): CompatibilityFinding {
  return {
    id: `finding-${code}`,
    code,
    severity: "BREAKING",
    path: "/accounts/{id}",
    method: "get",
    location: "response",
    description: `Detected ${code}.`,
    ...additions,
  };
}

describe("deterministic finding explanations", () => {
  it("creates every required explanation section for every supported finding rule", () => {
    const findings = ruleCases.map(([code]) => finding(code));
    const explanations = buildFindingExplanations(findings);

    expect(explanations).toHaveLength(ruleCases.length);
    for (const [index, [code, recommendationPhrase]] of ruleCases.entries()) {
      const explanation = explanations[index];
      expect(explanation).toMatchObject({
        findingId: `finding-${code}`,
        problemSummary: `Detected ${code}.`,
        changeLocation: {
          method: "GET",
          endpoint: "GET /accounts/{id}",
          openApiPath: "/accounts/{id}",
          approximate: true,
        },
        before: { available: false },
        after: { available: false },
        ruleReference: { id: code, classification: "BREAKING" },
      });
      expect(explanation?.whyItMatters).not.toBe("");
      expect(explanation?.potentialImpact).not.toBe("");
      expect(explanation?.recommendedAction.toLowerCase()).toContain(recommendationPhrase);
    }
  });

  it("matches values and location metadata from an actual compatibility finding", () => {
    const oldDocument = {
      openapi: "3.1.0",
      info: { title: "Accounts", version: "1.0.0" },
      paths: {
        "/accounts/{id}": {
          get: {
            responses: {
              "200": {
                description: "Account",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: { profile: { type: "string" } },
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
      ...oldDocument,
      info: { title: "Accounts", version: "2.0.0" },
      paths: {
        "/accounts/{id}": {
          get: {
            responses: {
              "200": {
                description: "Account",
                content: {
                  "application/json": {
                    schema: {
                      type: "object",
                      properties: { profile: { type: "integer" } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    };
    const actualFinding = compareApiContracts(oldDocument, newDocument).findings[0];
    if (!actualFinding) throw new Error("Expected the compatibility engine to produce a finding.");

    const [explanation] = buildFindingExplanations([actualFinding]);
    expect(explanation).toMatchObject({
      findingId: actualFinding.id,
      problemSummary: actualFinding.description,
      changeLocation: {
        method: "GET",
        endpoint: "GET /accounts/{id}",
        openApiPath: "/accounts/{id}",
        oldJsonPointer: "/paths/~1accounts~1{id}/get/responses/200/content/application~1json/schema/properties/profile",
        newJsonPointer: "/paths/~1accounts~1{id}/get/responses/200/content/application~1json/schema/properties/profile",
        jsonPointer: "/paths/~1accounts~1{id}/get/responses/200/content/application~1json/schema/properties/profile",
        property: "profile",
        responseStatusCode: "200",
        mediaType: "application/json",
      },
      before: { available: true, value: "string" },
      after: { available: true, value: "integer" },
      ruleReference: {
        id: actualFinding.code,
        classification: actualFinding.severity,
      },
    });
  });

  it("handles absent location and value metadata without inventing values", () => {
    const [explanation] = buildFindingExplanations([
      finding("PATH_REMOVED", {
        path: "",
        method: undefined,
        description: "",
        oldValue: undefined,
        newValue: undefined,
      }),
    ]);

    expect(explanation).toMatchObject({
      problemSummary: "An API path present in the old contract is absent from the new contract.",
      changeLocation: {},
      before: { available: false },
      after: { available: false },
      ruleReference: { id: "PATH_REMOVED", classification: "BREAKING" },
    });
    expect(explanation?.changeLocation).not.toHaveProperty("endpoint");
    expect(explanation?.changeLocation).not.toHaveProperty("jsonPointer");
    expect(explanation?.recommendedAction).not.toContain("undefined");
  });

  it("does not invent pointers when source-location metadata is absent", () => {
    const first = finding("RESPONSE_PROPERTY_REMOVED", {
      id: "first",
      propertyPath: 'profile["a/b~c"]',
      responseStatusCode: "200",
      mediaType: "application/json",
    });
    const second = finding("RESPONSE_REMOVED", {
      id: "second",
      responseStatusCode: "404",
    });
    const [firstExplanation, secondExplanation] = buildFindingExplanations([first, second]);

    expect(firstExplanation?.changeLocation.approximate).toBe(true);
    expect(firstExplanation?.changeLocation).not.toHaveProperty("jsonPointer");
    expect([firstExplanation?.findingId, secondExplanation?.findingId]).toEqual(["first", "second"]);
    expect(buildFindingExplanations([])).toEqual([]);
  });

  it("points at the changed parameter, nested schema property, and referenced component location", () => {
    const oldDocument = {
      openapi: "3.1.0",
      info: { title: "Accounts", version: "1.0.0" },
      components: {
        parameters: {
          Tenant: { name: "x-tenant", in: "header", required: false, schema: { type: "string" } },
        },
        schemas: {
          Account: {
            type: "object",
            properties: {
              profile: {
                type: "object",
                properties: { "code/key~": { type: "string" } },
              },
            },
          },
        },
      },
      paths: {
        "/accounts": {
          get: {
            parameters: [],
            responses: {
              "200": {
                description: "Account",
                content: {
                  "application/json": {
                    schema: { $ref: "#/components/schemas/Account" },
                  },
                },
              },
            },
          },
        },
      },
    };
    const newDocument = {
      ...oldDocument,
      info: { title: "Accounts", version: "2.0.0" },
      components: {
        ...oldDocument.components,
        parameters: {
          Tenant: {
            ...oldDocument.components.parameters.Tenant,
            required: true,
          },
        },
        schemas: {
          Account: {
            ...oldDocument.components.schemas.Account,
            properties: {
              profile: {
                type: "object",
                properties: { "code/key~": { type: "integer" } },
              },
            },
          },
        },
      },
      paths: {
        "/accounts": {
          get: {
            parameters: [{ $ref: "#/components/parameters/Tenant" }],
            responses: oldDocument.paths["/accounts"].get.responses,
          },
        },
      },
    };

    const report = compareApiContracts(oldDocument, newDocument);
    const parameterFinding = report.findings.find(
      (item) => item.code === "REQUIRED_PARAMETER_ADDED",
    );
    const nestedPropertyFinding = report.findings.find(
      (item) => item.code === "RESPONSE_PROPERTY_TYPE_CHANGED",
    );
    expect(parameterFinding?.sourceLocation).toEqual({
      newJsonPointer: "/components/parameters/Tenant",
    });
    expect(nestedPropertyFinding?.sourceLocation).toEqual({
      oldJsonPointer: "/components/schemas/Account/properties/profile/properties/code~1key~0",
      newJsonPointer: "/components/schemas/Account/properties/profile/properties/code~1key~0",
    });
    expect(nestedPropertyFinding?.oldValue).toBe("string");
    expect(nestedPropertyFinding?.newValue).toBe("integer");

    const parameterExplanation = buildFindingExplanations([parameterFinding!])[0];
    const nestedExplanation = buildFindingExplanations([nestedPropertyFinding!])[0];
    expect(parameterExplanation?.changeLocation.jsonPointer).toBe(
      "/components/parameters/Tenant",
    );
    expect(nestedExplanation?.changeLocation.jsonPointer).toBe(
      "/components/schemas/Account/properties/profile/properties/code~1key~0",
    );
  });
});
