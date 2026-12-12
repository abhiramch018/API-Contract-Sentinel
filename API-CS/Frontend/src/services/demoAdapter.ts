import type {
  AnalysisListItem,
  AnalysisRecord,
  ConsumerManifest,
  OpenApiDocument,
} from "@/types/analysis";

/**
 * Isolated development/demo fixture adapter.
 * Demo fixtures are strictly separated from live backend API responses
 * and are only returned when Demo Mode is explicitly enabled by the user.
 */
export const DEMO_ANALYSIS_ID = "demo-accounts-v2";

export const DEMO_OLD_SPEC: OpenApiDocument = {
  openapi: "3.1.0",
  info: { title: "Accounts & Billing API", version: "1.4.0" },
  paths: {
    "/accounts/{id}": {
      get: {
        summary: "Get account details",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": {
            description: "Account found",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    accountTier: { type: "string" },
                    balanceCents: { type: "integer" },
                    legacyRegionCode: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/accounts/{id}/invoices": {
      get: {
        summary: "List account invoices",
        responses: { "200": { description: "Invoice list" } },
      },
    },
    "/billing/webhooks": {
      post: {
        summary: "Register billing webhook",
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  url: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Created" } },
      },
    },
  },
};

export const DEMO_NEW_SPEC: OpenApiDocument = {
  openapi: "3.1.0",
  info: { title: "Accounts & Billing API", version: "2.0.0" },
  paths: {
    "/accounts/{id}": {
      get: {
        summary: "Get account details",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
          {
            name: "x-tenant-id",
            in: "header",
            required: true,
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": {
            description: "Account found",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    accountTier: { type: "integer" },
                    balanceCents: { type: "integer" },
                  },
                },
              },
            },
          },
        },
      },
    },
    "/billing/webhooks": {
      post: {
        summary: "Register billing webhook",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["url", "signingSecret"],
                properties: {
                  url: { type: "string" },
                  signingSecret: { type: "string" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Created" } },
      },
    },
  },
};

export const DEMO_CONSUMER_MANIFESTS: ConsumerManifest[] = [
  {
    consumerId: "web-portal",
    name: "Customer Web Portal",
    type: "FRONTEND",
    description: "React SPA for account management",
    dependencies: [
      {
        method: "get",
        path: "/accounts/{id}",
        responseProperties: ["id", "accountTier", "legacyRegionCode"],
      },
    ],
  },
  {
    consumerId: "ios-mobile",
    name: "iOS Mobile Client",
    type: "MOBILE",
    description: "Native iOS app v4.2",
    dependencies: [
      {
        method: "get",
        path: "/accounts/{id}",
        responseProperties: ["id", "balanceCents"],
      },
      {
        method: "get",
        path: "/accounts/{id}/invoices",
      },
    ],
  },
  {
    consumerId: "billing-worker",
    name: "Billing Reconciliation Worker",
    type: "BACKEND",
    description: "Internal Node.js billing cron",
    dependencies: [
      {
        method: "post",
        path: "/billing/webhooks",
        requestBodyProperties: ["url"],
      },
    ],
  },
  {
    consumerId: "partner-ledger",
    name: "External Partner Ledger",
    type: "EXTERNAL_PARTNER",
    description: "Read-only reporting partner",
    dependencies: [
      {
        method: "get",
        path: "/accounts/{id}",
        responseProperties: ["id"],
      },
    ],
  },
];

export const DEMO_ANALYSIS_RECORD: AnalysisRecord = {
  analysisId: DEMO_ANALYSIS_ID,
  isDemo: true,
  createdAt: "2026-12-10T14:30:00.000Z",
  updatedAt: "2026-12-10T14:30:04.000Z",
  oldSpecification: {
    title: "Accounts & Billing API",
    version: "1.4.0",
    openapiVersion: "3.1.0",
    pathCount: 3,
    operationCount: 3,
  },
  newSpecification: {
    title: "Accounts & Billing API",
    version: "2.0.0",
    openapiVersion: "3.1.0",
    pathCount: 2,
    operationCount: 2,
  },
  summary: {
    oldSpecification: {
      title: "Accounts & Billing API",
      version: "1.4.0",
      openapiVersion: "3.1.0",
      pathCount: 3,
      operationCount: 3,
    },
    newSpecification: {
      title: "Accounts & Billing API",
      version: "2.0.0",
      openapiVersion: "3.1.0",
      pathCount: 2,
      operationCount: 2,
    },
    compatibility: {
      totalFindings: 6,
      breakingChanges: 6,
      nonBreakingChanges: 0,
    },
    consumerImpact: {
      totalConsumers: 4,
      directlyImpacted: 3,
      possiblyImpacted: 1,
      noKnownImpact: 0,
    },
  },
  compatibilityReport: {
    summary: {
      totalFindings: 6,
      breakingChanges: 6,
      nonBreakingChanges: 0,
    },
    findings: [
      {
        id: "f-001",
        code: "PATH_REMOVED",
        severity: "BREAKING",
        path: "/accounts/{id}/invoices",
        location: "path",
        description: "Path /accounts/{id}/invoices was removed in the new specification.",
        oldValue: { get: { summary: "List account invoices" } },
        newValue: undefined,
      },
      {
        id: "f-002",
        code: "REQUIRED_PARAMETER_ADDED",
        severity: "BREAKING",
        path: "/accounts/{id}",
        method: "get",
        location: "request-parameter",
        parameterName: "x-tenant-id",
        parameterIn: "header",
        description: "New required header parameter 'x-tenant-id' was added to GET /accounts/{id}.",
        oldValue: undefined,
        newValue: { name: "x-tenant-id", in: "header", required: true },
      },
      {
        id: "f-003",
        code: "RESPONSE_PROPERTY_REMOVED",
        severity: "BREAKING",
        path: "/accounts/{id}",
        method: "get",
        location: "response-schema",
        responseStatusCode: "200",
        mediaType: "application/json",
        propertyPath: "legacyRegionCode",
        description: "Response property 'legacyRegionCode' was removed from 200 application/json.",
        oldValue: { type: "string" },
        newValue: undefined,
      },
      {
        id: "f-004",
        code: "RESPONSE_PROPERTY_TYPE_CHANGED",
        severity: "BREAKING",
        path: "/accounts/{id}",
        method: "get",
        location: "response-schema",
        responseStatusCode: "200",
        mediaType: "application/json",
        propertyPath: "accountTier",
        description: "Response property 'accountTier' type changed from 'string' to 'integer'.",
        oldValue: "string",
        newValue: "integer",
      },
      {
        id: "f-005",
        code: "REQUEST_BODY_REQUIRED",
        severity: "BREAKING",
        path: "/billing/webhooks",
        method: "post",
        location: "request-body",
        description: "Request body on POST /billing/webhooks changed from optional to required.",
        oldValue: { required: false },
        newValue: { required: true },
      },
      {
        id: "f-006",
        code: "REQUIRED_REQUEST_PROPERTY_ADDED",
        severity: "BREAKING",
        path: "/billing/webhooks",
        method: "post",
        location: "request-schema",
        mediaType: "application/json",
        propertyPath: "signingSecret",
        description: "Required request body property 'signingSecret' was added to POST /billing/webhooks.",
        oldValue: undefined,
        newValue: { type: "string", required: true },
      },
    ],
    diagnostics: [],
  },
  consumerImpactReport: {
    summary: {
      totalConsumers: 4,
      directlyImpacted: 3,
      possiblyImpacted: 1,
      noKnownImpact: 0,
    },
    impacts: [
      {
        consumerId: "web-portal",
        consumerName: "Customer Web Portal",
        impactLevel: "DIRECT_IMPACT",
        findingIds: ["f-002", "f-003", "f-004"],
        affectedOperations: [{ method: "GET", path: "/accounts/{id}" }],
        explanations: [
          "Uses response properties 'accountTier' and 'legacyRegionCode' on GET /accounts/{id}.",
          "Must supply new required header 'x-tenant-id'.",
        ],
        affectedDetails: [
          {
            findingId: "f-002",
            parameterName: "x-tenant-id",
            parameterIn: "header",
          },
          {
            findingId: "f-003",
            propertyPath: "legacyRegionCode",
            responseStatusCode: "200",
            mediaType: "application/json",
          },
          {
            findingId: "f-004",
            propertyPath: "accountTier",
            responseStatusCode: "200",
            mediaType: "application/json",
          },
        ],
      },
      {
        consumerId: "ios-mobile",
        consumerName: "iOS Mobile Client",
        impactLevel: "DIRECT_IMPACT",
        findingIds: ["f-001", "f-002"],
        affectedOperations: [
          { method: "GET", path: "/accounts/{id}/invoices" },
          { method: "GET", path: "/accounts/{id}" },
        ],
        explanations: [
          "Depends on removed path GET /accounts/{id}/invoices.",
          "Must supply new required header 'x-tenant-id' on GET /accounts/{id}.",
        ],
        affectedDetails: [
          { findingId: "f-001" },
          { findingId: "f-002", parameterName: "x-tenant-id", parameterIn: "header" },
        ],
      },
      {
        consumerId: "billing-worker",
        consumerName: "Billing Reconciliation Worker",
        impactLevel: "DIRECT_IMPACT",
        findingIds: ["f-005", "f-006"],
        affectedOperations: [{ method: "POST", path: "/billing/webhooks" }],
        explanations: [
          "POST /billing/webhooks now requires a request body and 'signingSecret'.",
        ],
        affectedDetails: [
          { findingId: "f-005" },
          { findingId: "f-006", propertyPath: "signingSecret", mediaType: "application/json" },
        ],
      },
      {
        consumerId: "partner-ledger",
        consumerName: "External Partner Ledger",
        impactLevel: "POSSIBLE_IMPACT",
        findingIds: ["f-002"],
        affectedOperations: [{ method: "GET", path: "/accounts/{id}" }],
        explanations: [
          "Calls GET /accounts/{id} which added required header 'x-tenant-id'.",
        ],
        affectedDetails: [
          { findingId: "f-002", parameterName: "x-tenant-id", parameterIn: "header" },
        ],
      },
    ],
    diagnostics: [],
  },
  findingExplanations: [
    {
      findingId: "f-001",
      problemSummary: "Path /accounts/{id}/invoices was removed in the new specification.",
      changeLocation: {
        endpoint: "/accounts/{id}/invoices",
        openApiPath: "/accounts/{id}/invoices",
        approximate: true,
      },
      before: { available: true, value: { get: { summary: "List account invoices" } } },
      after: { available: false },
      whyItMatters: "The new contract no longer declares this path, so callers cannot rely on it as a supported API path.",
      potentialImpact: "Consumers that call path '/accounts/{id}/invoices' may need to change their integration. The consumer impact report lists declared dependencies it could match.",
      recommendedAction: "If this path must remain compatible, restore '/accounts/{id}/invoices' or publish a replacement path and update its declared consumers. No replacement path is recorded in this finding.",
      ruleReference: { id: "PATH_REMOVED", classification: "BREAKING" },
    },
    {
      findingId: "f-002",
      problemSummary: "New required header parameter 'x-tenant-id' was added to GET /accounts/{id}.",
      changeLocation: {
        method: "GET",
        endpoint: "GET /accounts/{id}",
        openApiPath: "/accounts/{id}",
        approximate: true,
        parameterName: "x-tenant-id",
        parameterIn: "header",
      },
      before: { available: true, value: null },
      after: { available: true, value: true },
      whyItMatters: "The updated operation requires an input that was not declared in the old contract.",
      potentialImpact: "Callers of GET /accounts/{id} must account for the new header parameter 'x-tenant-id'.",
      recommendedAction: "Update callers of GET /accounts/{id} to supply the new header parameter 'x-tenant-id'. If that cannot be coordinated, consider making it optional during the compatibility period.",
      ruleReference: { id: "REQUIRED_PARAMETER_ADDED", classification: "BREAKING" },
    },
    {
      findingId: "f-003",
      problemSummary: "Response property 'legacyRegionCode' was removed from 200 application/json.",
      changeLocation: {
        method: "GET",
        endpoint: "GET /accounts/{id}",
        openApiPath: "/accounts/{id}",
        approximate: true,
        schema: "Response schema",
        property: "legacyRegionCode",
        responseStatusCode: "200",
        mediaType: "application/json",
      },
      before: { available: true, value: { type: "string" } },
      after: { available: true, value: null },
      whyItMatters: "The updated contract no longer guarantees this property in the described response.",
      potentialImpact: "Consumers that read property 'legacyRegionCode' from GET /accounts/{id} (200) can no longer rely on that property being present.",
      recommendedAction: "Update consumers of GET /accounts/{id} so they do not depend on property 'legacyRegionCode', or retain the property in the response contract for compatibility.",
      ruleReference: { id: "RESPONSE_PROPERTY_REMOVED", classification: "BREAKING" },
    },
    {
      findingId: "f-004",
      problemSummary: "Response property 'accountTier' type changed from 'string' to 'integer'.",
      changeLocation: {
        method: "GET",
        endpoint: "GET /accounts/{id}",
        openApiPath: "/accounts/{id}",
        approximate: true,
        schema: "Response schema",
        property: "accountTier",
        responseStatusCode: "200",
        mediaType: "application/json",
      },
      before: { available: true, value: "string" },
      after: { available: true, value: "integer" },
      whyItMatters: "The updated output type is not compatible with the type recorded in the previous contract.",
      potentialImpact: "Consumers that deserialize or process property 'accountTier' from GET /accounts/{id} must account for the changed type.",
      recommendedAction: "Update response models and consumers of property 'accountTier' to accept the new type 'integer', or preserve the previous type in the response contract.",
      ruleReference: { id: "RESPONSE_PROPERTY_TYPE_CHANGED", classification: "BREAKING" },
    },
    {
      findingId: "f-005",
      problemSummary: "Request body on POST /billing/webhooks changed from optional to required.",
      changeLocation: {
        method: "POST",
        endpoint: "POST /billing/webhooks",
        openApiPath: "/billing/webhooks",
        approximate: true,
        schema: "Request body schema",
      },
      before: { available: true, value: { required: false } },
      after: { available: true, value: { required: true } },
      whyItMatters: "A request without a body no longer conforms to the updated operation contract.",
      potentialImpact: "Callers of POST /billing/webhooks must provide a request body when invoking this operation.",
      recommendedAction: "Update callers of POST /billing/webhooks to send a body matching the updated request schema. If existing callers cannot be updated together, retain optional body semantics until they are ready.",
      ruleReference: { id: "REQUEST_BODY_REQUIRED", classification: "BREAKING" },
    },
    {
      findingId: "f-006",
      problemSummary: "Required request body property 'signingSecret' was added to POST /billing/webhooks.",
      changeLocation: {
        method: "POST",
        endpoint: "POST /billing/webhooks",
        openApiPath: "/billing/webhooks",
        approximate: true,
        schema: "Request body schema",
        property: "signingSecret",
        mediaType: "application/json",
      },
      before: { available: true, value: null },
      after: { available: true, value: { type: "string", required: true } },
      whyItMatters: "Requests that omit this property no longer satisfy the updated request schema.",
      potentialImpact: "Callers that submit a body to POST /billing/webhooks must account for property 'signingSecret' in 'application/json'.",
      recommendedAction: "Update request builders for POST /billing/webhooks to include property 'signingSecret' with a value that satisfies its schema. If callers cannot be coordinated, keep the property optional until they are ready.",
      ruleReference: { id: "REQUIRED_REQUEST_PROPERTY_ADDED", classification: "BREAKING" },
    },
  ],
};

export const DEMO_ANALYSIS_LIST: AnalysisListItem[] = [
  {
    analysisId: DEMO_ANALYSIS_ID,
    isDemo: true,
    oldSpecification: DEMO_ANALYSIS_RECORD.oldSpecification,
    newSpecification: DEMO_ANALYSIS_RECORD.newSpecification,
    summary: DEMO_ANALYSIS_RECORD.summary,
    createdAt: DEMO_ANALYSIS_RECORD.createdAt,
    updatedAt: DEMO_ANALYSIS_RECORD.updatedAt,
  },
];
