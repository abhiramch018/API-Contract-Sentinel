# API Contract Sentinel

**Find potentially breaking API changes before they surprise the applications that depend on them.**

API Contract Sentinel (API-CS) is a web-based API compatibility analysis tool. It compares an existing OpenAPI contract with a proposed version, identifies supported breaking changes using deterministic rules, and maps those findings against consumer dependencies supplied by the user. It then produces an explainable report that developers can review before releasing an API change.

The project focuses on a practical engineering problem: an API provider may change an endpoint, parameter, or response schema without having a clear view of which known clients rely on it. API-CS brings contract comparison and declared-consumer impact analysis into one workflow.

> **Project scope:** API Contract Sentinel currently provides deterministic OpenAPI comparison, consumer-manifest analysis, rule-based finding explanations, MongoDB-backed analysis history, and a guarded live-validation workflow. It does not claim complete OpenAPI semantic coverage or automatic discovery of every downstream service.

---

## Project at a glance

| | |
|---|---|
| **Project** | API Contract Sentinel (API-CS) |
| **Frontend** | React, TypeScript, Vite |
| **Backend** | Node.js, Express, TypeScript |
| **Database** | MongoDB with Mongoose |
| **API contract format** | OpenAPI 3.0 and 3.1, JSON or YAML |
| **Analysis approach** | Deterministic, rule-based compatibility engine |
| **Repository** | [GitHub source code](https://github.com/abhiramch018/API-Contract-Sentinel) |
| **Frontend deployment** | [Open API Contract Sentinel](https://apicontractsentinelfrontend.vercel.app) |
| **Backend health endpoint** | [Check backend health](https://api-contract-sentinel-2d69.onrender.com/api/health) |

The hosted links are provided for evaluation. Availability depends on the deployment and its configured environment, including the MongoDB connection.

## 1. The problem we are solving

An API is often consumed by more than one application. A single provider may support a web frontend, mobile applications, internal backend services, and external partners.

Consider an API response that originally contains:

```json
{
  "id": 101,
  "name": "Laptop",
  "price": 65000,
  "description": "Gaming laptop"
}
```

A later API release might remove `description` or change the type of `price`. The provider may consider the update complete, but a consumer that reads `description` or expects `price` to have its previous type may need a code change.

A basic text diff can show that two documents are different. It does not necessarily explain the compatibility meaning of each change or which declared consumers depend on the affected operation or property.

### Why API Contract Sentinel?

API Contract Sentinel was built to make those changes easier to review before release. It answers three practical questions:

1. **What changed?** Compare the old and new API contracts and identify supported compatibility changes.
2. **Why does it matter?** Explain the affected endpoint or schema location, the before/after values where available, and the potential consequence.
3. **Who might be affected?** Match breaking findings against dependency information supplied for known consumers.

The goal is to give developers a clearer basis for coordinating API changes and updating dependent applications.

## 2. What goes into the application, and what comes out?

An analysis uses three inputs:

| Input | What it represents | Required? |
|---|---|---|
| **Old Specification (Baseline)** | The existing API contract before the proposed change. | Yes |
| **New Specification (Candidate)** | The updated API contract being evaluated. | Yes |
| **Consumer Manifests** | A JSON/YAML array describing known applications, their types, and the API operations or properties they use. | The array is required; it can be empty (`[]`). |

The backend validates the inputs, parses both OpenAPI documents, runs the compatibility engine, maps breaking findings to the supplied consumer dependencies, creates deterministic explanations, and saves the analysis in MongoDB.

The resulting report includes:

- Compatibility summary and breaking/non-breaking finding counts.
- Individual findings with a rule identifier and affected operation.
- Before/after values when recorded in the finding.
- OpenAPI document locations and JSON Pointers when available.
- Rule-based explanations, potential impact, and recommended actions.
- Consumer impact classifications and matched operations.
- A saved analysis record that can be opened again from Analysis History.

**Important:** Consumer impact is calculated from the manifests supplied to the analysis. The application does not automatically scan source repositories or discover undeclared downstream dependencies. `NO_KNOWN_IMPACT` means no supplied dependency matched a breaking finding; it is not proof that a consumer cannot be affected.

## 3. Application walkthrough

### 3.1 Dashboard

The Dashboard is the starting point for the application. It provides an overview of saved analyses, compatibility metrics, consumer-impact metrics, backend health, historical trends, and recent analysis records. Metric values change as analyses are added; the screenshot shows one example state, not fixed application totals.

![API Contract Sentinel Dashboard](docs/screenshots/dashboard.png)

### 3.2 New Contract Analysis — input page

The New Analysis page contains three input areas:

- **Old Specification (Baseline):** paste the existing OpenAPI document or upload a JSON/YAML file. Use **Validate** to check it with the backend.
- **New Specification (Candidate):** paste or upload the proposed contract and use **Validate** to check it.
- **Consumer Manifests:** paste or upload the consumer dependency array. Use `[]` if you do not have consumer information for this run.

The **Load Sample Specs** control fills the three input areas with the application's bundled demonstration specifications and consumer manifests.

![New Contract Analysis input page](docs/screenshots/analysis-input.png)

### 3.3 Analysis Results — output page

After a successful run, the application navigates to the Analysis Results page. It presents the compatibility summary, breaking findings, consumer impact, charts, and detailed explanations. Expand a finding to review the affected location, before/after values when available, why the change matters, potential impact, recommended action, and rule reference.

The report is generated from the submitted specifications and manifests. Different inputs can produce different findings and consumer-impact counts.

![API Contract Sentinel analysis results](docs/screenshots/analysis-output.png)

## 4. How to run an analysis — step by step

1. **Open the application.** Visit the [deployed frontend](https://apicontractsentinelfrontend.vercel.app). The Dashboard opens first.
2. **Go to New Analysis.** Select **New Analysis** in the left sidebar, or use the Dashboard's **New Analysis** action.
3. **Enter the old contract.** In **Old Specification (Baseline)**, paste the existing OpenAPI JSON/YAML document, or select **Upload** and choose a `.json`, `.yaml`, or `.yml` file.
4. **Validate the old contract.** Click **Validate** in the Old Specification section. Check the validation result before continuing.
5. **Enter the new contract.** In **New Specification (Candidate)**, paste or upload the updated OpenAPI document.
6. **Validate the new contract.** Click **Validate** in the New Specification section.
7. **Provide consumer information.** In **Consumer Manifests**, enter a JSON/YAML array or use **Upload Manifests**. For a contract-only comparison, leave the value as `[]`. For consumer-impact analysis, provide accurate dependency declarations.
8. **Run the comparison.** Scroll to the bottom of the page and click **Run Contract Analysis**.
9. **Review the output.** When the analysis succeeds, the application automatically opens the Analysis Results page. Review compatibility findings and their explanations, then inspect the Consumer Impact section if manifests were supplied.
10. **Reopen the report later.** Select **Analysis History** in the sidebar to browse saved analyses and open a previous report.

For a first-time demonstration, click **Load Sample Specs** instead of preparing the inputs manually. It fills the baseline, candidate, and consumer-manifest fields with the bundled example data. You can then click **Run Contract Analysis** to follow the workflow.

## 5. Example input and expected result

The following example mirrors the Accounts & Billing API scenario included in the frontend's bundled demonstration fixtures. It illustrates the kind of contract changes the tool is designed to report.

### 5.1 Old Specification (Baseline)

Save this as `old-openapi.json`, or paste it into the Old Specification field:

```json
{
  "openapi": "3.1.0",
  "info": {
    "title": "Accounts & Billing API",
    "version": "1.4.0"
  },
  "paths": {
    "/accounts/{id}": {
      "get": {
        "summary": "Get account details",
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": { "type": "string" }
          }
        ],
        "responses": {
          "200": {
            "description": "Account found",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "id": { "type": "string" },
                    "accountTier": { "type": "string" },
                    "balanceCents": { "type": "integer" },
                    "legacyRegionCode": { "type": "string" }
                  }
                }
              }
            }
          }
        }
      }
    },
    "/accounts/{id}/invoices": {
      "get": {
        "summary": "List account invoices",
        "responses": {
          "200": { "description": "Invoice list" }
        }
      }
    },
    "/billing/webhooks": {
      "post": {
        "summary": "Register billing webhook",
        "requestBody": {
          "required": false,
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "properties": {
                  "url": { "type": "string" }
                }
              }
            }
          }
        },
        "responses": {
          "201": { "description": "Created" }
        }
      }
    }
  }
}
```

### 5.2 New Specification (Candidate)

Save this as `new-openapi.json`, or paste it into the New Specification field:

```json
{
  "openapi": "3.1.0",
  "info": {
    "title": "Accounts & Billing API",
    "version": "2.0.0"
  },
  "paths": {
    "/accounts/{id}": {
      "get": {
        "summary": "Get account details",
        "parameters": [
          {
            "name": "id",
            "in": "path",
            "required": true,
            "schema": { "type": "string" }
          },
          {
            "name": "x-tenant-id",
            "in": "header",
            "required": true,
            "schema": { "type": "string" }
          }
        ],
        "responses": {
          "200": {
            "description": "Account found",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "properties": {
                    "id": { "type": "string" },
                    "accountTier": { "type": "integer" },
                    "balanceCents": { "type": "integer" }
                  }
                }
              }
            }
          }
        }
      }
    },
    "/billing/webhooks": {
      "post": {
        "summary": "Register billing webhook",
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "required": ["url", "signingSecret"],
                "properties": {
                  "url": { "type": "string" },
                  "signingSecret": { "type": "string" }
                }
              }
            }
          }
        },
        "responses": {
          "201": { "description": "Created" }
        }
      }
    }
  }
}
```

### 5.3 Consumer Manifests

Paste this array into **Consumer Manifests**. It declares four example consumers and the operations/properties they use:

```json
[
  {
    "consumerId": "web-portal",
    "name": "Customer Web Portal",
    "type": "FRONTEND",
    "description": "Web application for account management",
    "dependencies": [
      {
        "method": "get",
        "path": "/accounts/{id}",
        "responseProperties": ["id", "accountTier", "legacyRegionCode"]
      }
    ]
  },
  {
    "consumerId": "ios-mobile",
    "name": "iOS Mobile Client",
    "type": "MOBILE",
    "description": "Mobile application",
    "dependencies": [
      {
        "method": "get",
        "path": "/accounts/{id}",
        "responseProperties": ["id", "balanceCents"]
      },
      {
        "method": "get",
        "path": "/accounts/{id}/invoices"
      }
    ]
  },
  {
    "consumerId": "billing-worker",
    "name": "Billing Reconciliation Worker",
    "type": "BACKEND",
    "description": "Internal billing service",
    "dependencies": [
      {
        "method": "post",
        "path": "/billing/webhooks",
        "requestBodyProperties": ["url"]
      }
    ]
  },
  {
    "consumerId": "partner-ledger",
    "name": "External Partner Ledger",
    "type": "EXTERNAL_PARTNER",
    "description": "External reporting integration",
    "dependencies": [
      {
        "method": "get",
        "path": "/accounts/{id}",
        "responseProperties": ["id"]
      }
    ]
  }
]
```

### 5.4 What changed?

The candidate contract introduces six changes covered by the current compatibility rules:

| Change in the candidate contract | Compatibility finding |
|---|---|
| `/accounts/{id}/invoices` was removed. | `PATH_REMOVED` |
| Required header `x-tenant-id` was added to `GET /accounts/{id}`. | `REQUIRED_PARAMETER_ADDED` |
| Response property `legacyRegionCode` was removed. | `RESPONSE_PROPERTY_REMOVED` |
| Response property `accountTier` changed from `string` to `integer`. | `RESPONSE_PROPERTY_TYPE_CHANGED` |
| The request body for `POST /billing/webhooks` changed from optional to required. | `REQUEST_BODY_REQUIRED` |
| Required request property `signingSecret` was added. | `REQUIRED_REQUEST_PROPERTY_ADDED` |

### 5.5 Example output summary

The repository's bundled Accounts & Billing demonstration record illustrates the following summary for this scenario:

| Result | Example value |
|---|---:|
| Total compatibility findings | 6 |
| Breaking changes | 6 |
| Non-breaking changes | 0 |
| Consumers supplied | 4 |
| Directly impacted consumers | 3 |
| Possibly impacted consumers | 1 |
| Consumers with no known impact | 0 |

These are example-fixture values, not fixed totals. The report for another pair of specifications or another set of consumer manifests can differ. Always review the individual findings and diagnostics rather than relying only on the summary counts.

## 6. Compatibility rules currently supported

The deterministic engine currently defines these ten finding categories:

| Rule identifier | What it detects |
|---|---|
| `PATH_REMOVED` | A path present in the old contract is absent from the new contract. |
| `OPERATION_REMOVED` | An HTTP operation has been removed from a path. |
| `REQUEST_PARAMETER_REQUIRED` | An existing request parameter changed from optional to required. |
| `REQUIRED_PARAMETER_ADDED` | A new required request parameter was added. |
| `REQUEST_BODY_REQUIRED` | An operation's request body changed from optional to required. |
| `REQUIRED_REQUEST_PROPERTY_ADDED` | A request-body property was added or changed to required. |
| `RESPONSE_PROPERTY_REMOVED` | A response property from the old schema is absent from the new schema. |
| `RESPONSE_PROPERTY_TYPE_CHANGED` | A response property changed to an incompatible schema type. |
| `RESPONSE_REMOVED` | A response status declared in the old contract is absent from the new contract. |
| `RESPONSE_MEDIA_TYPE_REMOVED` | A response media type was removed for a response status. |

Findings are classified as `BREAKING` or `NON_BREAKING`. The engine also returns diagnostics for constructs it cannot fully analyze, including unsupported schema keywords, unresolved references, external references, and reference cycles. A diagnostic means that part of the contract was not fully classified; it should be reviewed rather than treated as evidence that the change is safe.

**Scope note:** The rules above describe the currently implemented checks. They are not a claim that every possible OpenAPI change or schema interaction is detected.

## 7. Consumer impact analysis

Consumer manifests describe the dependencies that are known to the team. Each manifest contains:

- `consumerId`: a unique identifier for the consumer.
- `name`: a readable consumer name.
- `type`: one of `FRONTEND`, `MOBILE`, `BACKEND`, or `EXTERNAL_PARTNER`.
- `dependencies`: the HTTP operations and optional request/response details used by that consumer.

Each dependency requires `method` and `path`. Optional details include `requestParameters`, `requestBodyProperties`, `responseProperties`, `responseStatusCode`, and `mediaType`.

The report uses three impact levels:

- `DIRECT_IMPACT`: a declared dependency directly matches a breaking finding.
- `POSSIBLE_IMPACT`: the operation is relevant, but the supplied dependency detail does not establish the same level of direct match.
- `NO_KNOWN_IMPACT`: no declared dependency matched the breaking findings.

A manifest is a declaration supplied by the user; it is not automatically extracted from the consumer's source code. Keep manifests current for more useful impact results. An empty array (`[]`) is valid and still allows contract comparison, but no consumer-level impact can be attributed without consumer records.

## 8. Architecture and project structure

### High-level analysis flow

```mermaid
flowchart TD
    A[Old OpenAPI contract] --> D[Frontend input and parsing]
    B[New OpenAPI contract] --> D
    C[Consumer manifests] --> D
    D --> E[Express API]
    E --> F[Request and manifest validation]
    F --> G[OpenAPI parsing and validation]
    G --> H[Deterministic compatibility engine]
    H --> I[Consumer impact engine]
    I --> J[Rule-based finding explanations]
    J --> K[MongoDB analysis repository]
    K --> L[Results page and analysis history]
```

### Repository structure

```text
API-Contract-Sentinel/
├── README.md
├── docs/
│   └── screenshots/
│       ├── dashboard.png
│       ├── analysis-input.png
│       └── analysis-output.png
└── API-CS/
    ├── Backend/
    │   └── src/
    │       ├── controllers/
    │       ├── database/
    │       ├── middleware/
    │       ├── models/
    │       ├── repositories/
    │       ├── routes/
    │       ├── services/
    │       │   ├── analysis/
    │       │   ├── compatibility/
    │       │   ├── consumer-impact/
    │       │   ├── live-validation/
    │       │   └── openapi/
    │       ├── tests/
    │       └── utils/
    └── Frontend/
        └── src/
            ├── components/
            ├── hooks/
            ├── layouts/
            ├── pages/
            ├── services/
            ├── styles/
            ├── types/
            └── utils/
```

### Main backend responsibilities

| Area | Responsibility |
|---|---|
| `routes/` and `controllers/` | Define API routes and translate HTTP requests into service calls. |
| `services/openapi/` | Parse and validate OpenAPI input. |
| `services/compatibility/` | Compare the contracts and generate findings and diagnostics. |
| `services/consumer-impact/` | Validate manifests and map breaking findings to declared dependencies. |
| `services/analysis/` | Coordinate the analysis workflow, explanations, and persistence. |
| `services/live-validation/` | Apply target policy, build an HTTP request, execute it, and validate its response. |
| `repositories/`, `models/`, `database/` | Persist analyses and manage the MongoDB connection. |
| `middleware/` | Handle request errors and guarded route security. |

## 9. Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 18, TypeScript, Vite |
| Routing and server state | React Router, TanStack Query |
| UI and charts | Tailwind CSS, custom UI components, Lucide React, Recharts, Sonner |
| Backend | Node.js, Express, TypeScript |
| Validation and specification parsing | Zod, Swagger Parser, js-yaml |
| Database | MongoDB, Mongoose |
| HTTP and security middleware | CORS, Helmet, Multer, guarded live-validation target policy |
| Testing | Vitest, Supertest |
| Development | npm, Git |

## 10. Run the project locally

### Prerequisites

- Node.js and npm.
- MongoDB running locally, or an accessible MongoDB connection string.
- Git.

### Step 1 — Clone the repository

```bash
git clone https://github.com/abhiramch018/API-Contract-Sentinel.git
cd API-Contract-Sentinel
```

The application source is inside the `API-CS` directory.

### Step 2 — Configure and start the backend

Open a terminal:

```bash
cd API-CS/Backend
npm install
```

Copy `.env.example` to `.env` and configure the database connection:

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/api_contract_sentinel
NODE_ENV=development
LIVE_VALIDATION_ALLOWED_ORIGINS=
LIVE_VALIDATION_ALLOWED_PRIVATE_IPS=
LIVE_VALIDATION_TIMEOUT_MS=8000
LIVE_VALIDATION_MAX_RESPONSE_BYTES=1048576
```

Start the backend:

```bash
npm run dev
```

The backend connects to MongoDB before it starts listening. If the initial database connection fails, server startup is aborted. The default local backend port is `5000`.

### Step 3 — Configure and start the frontend

Open a **second terminal** at the repository root:

```bash
cd API-CS/Frontend
npm install
```

Copy `.env.example` to `.env` and set the backend URL:

```env
VITE_API_BASE_URL=http://localhost:5000
```

Start the frontend:

```bash
npm run dev
```

Vite uses port `5173` by default. Open [http://localhost:5173](http://localhost:5173) in your browser.

## 11. Backend API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Reports server availability and MongoDB readiness. |
| `POST` | `/api/openapi/validate` | Validates an OpenAPI JSON body or one uploaded JSON/YAML file. |
| `POST` | `/api/analyses` | Compares two specifications, analyzes consumer manifests, and saves the report. |
| `GET` | `/api/analyses` | Lists paginated analysis summaries. |
| `GET` | `/api/analyses/:id` | Retrieves a saved analysis by its ID. |
| `POST` | `/api/live-validation/run` | Runs guarded live API validation when trusted security and target allowlists are configured. |

The analysis creation request has this overall shape:

```json
{
  "oldSpecification": { "openapi": "3.1.0", "info": { "title": "Example API", "version": "1.0.0" }, "paths": {} },
  "newSpecification": { "openapi": "3.1.0", "info": { "title": "Example API", "version": "2.0.0" }, "paths": {} },
  "consumerManifests": []
}
```

The `consumerManifests` field must be an array (an empty array is valid). A successful `POST /api/analyses` returns HTTP `201` with an analysis ID, summary, compatibility report, consumer-impact report, deterministic finding explanations, and creation timestamp. Analysis listing supports `page` and `limit`; the maximum page size is 100.

## 12. Testing and quality checks

Run backend checks:

```bash
cd API-CS/Backend
npm test
npm run build
```

Run frontend checks:

```bash
cd API-CS/Frontend
npm test
npm run lint
npm run build
```

The backend test suite covers the analysis workflow and repository, compatibility engine, consumer-impact engine, finding explanations, OpenAPI parser, and live-validation behavior/security. The frontend test suite includes API-client tests.

These are the test and build commands defined by the repository. Run them in your own environment before submitting changes; results can depend on your Node.js/npm versions and environment configuration.

## 13. Code0 / CodeZero development experience

## AI-Assisted Development with CodeZero

As part of the Frigga Cloud development assessment, I used **CodeZero (Code0)**, Frigga Cloud's VS Code extension, during the initial stages of API Contract Sentinel.

My primary use of CodeZero was to understand the existing workspace, explore the project structure, and plan the foundation for a TypeScript-based MERN application.

Rather than immediately starting implementation, I used it to establish how the project should be organized and how the frontend and backend responsibilities should be separated.

### Development Activities

| Activity | How CodeZero Was Used | Decision and Outcome |
|---|---|---|
| **1. Workspace Inspection** | Asked CodeZero to inspect the existing workspace, identify project files and technologies, check the Git state, and recommend initial setup steps. | Used the repository inspection as the starting point for organizing the project and identifying the development requirements. |
| **2. Project Structure Planning** | Explored how to organize the application into a maintainable MERN project structure. CodeZero suggested organizing the project under an `API-CS` directory with separate frontend and backend modules. | Organized the project into `API-CS/Backend` and `API-CS/Frontend`, keeping server-side and client-side responsibilities separate. |
| **3. Technology and Setup Planning** | Used CodeZero's initial planning guidance to establish a TypeScript-based MERN foundation and identify the technologies needed for the application. | Adopted React, Vite and TypeScript for the frontend, and Node.js, Express, TypeScript and MongoDB with Mongoose for the backend. The resulting project manifests and directory structure reflect these decisions. |

### How CodeZero Helped

CodeZero helped establish the initial direction of the project before feature implementation began.

One important contribution was the recommendation to separate the application into dedicated frontend and backend modules. This provided a clear starting architecture and made it easier to organize the implementation of the API compatibility engine, consumer impact analysis, database integration, and user interface.

It helped me approach the assessment as a structured software engineering project rather than starting with an unorganized collection of application files.

### My Experience and Feedback

**What worked well**

- Helped me understand the initial project workspace.
- Provided a starting point for architecture and folder-structure decisions.
- Helped translate the assessment requirements into an initial development structure.

**What could be improved**

My use of CodeZero in this project was concentrated mainly on initial understanding and planning. I did not use its agent-assisted implementation and review workflows extensively enough to evaluate those capabilities through this project.

**My suggestion**

A more guided workflow connecting repository exploration, architecture decisions, implementation tasks, and verification commands would make it easier for developers to move from understanding a project to executing a well-defined development plan.

### Understanding the Role of CodeZero

CodeZero provides repository context and structured engineering workflows, while a connected coding agent performs the implementation work.

Its workflow can be understood through three stages:

1. **Understand** — Explore the repository, existing architecture, and implementation context.
2. **Plan** — Organize requirements and review the proposed development approach.
3. **Build** — Work with a connected coding agent to implement the approved changes.

For this project, CodeZero contributed primarily to the initial understanding and planning stages.

**Official Resources:**
- [CodeZero — VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=frigga.code0)
- [CodeZero Documentation](https://frigga.cloud/docs/code0)
- [How CodeZero Works](https://frigga.cloud/docs/code0/how-code0-works)
## 14. Security, limitations, and responsible use

- **Authentication:** The core analysis create/list/detail endpoints and OpenAPI validation endpoint currently do not include application-level authentication/authorization integration. Do not expose them as a public multi-user service without adding and testing access controls.
- **Live validation is disabled by default:** It remains fail-closed unless trusted server-side authentication and authorization middleware are supplied and target origins are explicitly allowlisted. Do not enable arbitrary outbound URLs.
- **Consumer data is supplied by the user:** Impact analysis can only match the dependency information present in the submitted manifests. Missing or outdated manifests can make the impact report incomplete.
- **Finite rule coverage:** The compatibility engine implements the rule categories listed above; it does not claim to understand every possible OpenAPI schema construct or semantic change.
- **Diagnostics need review:** Unsupported schema constructs, unresolved references, and other diagnostics indicate analysis limits. They should not be interpreted as a guarantee of compatibility.
- **No automatic pull-request checks:** The current repository does not implement an automated GitHub pull-request compatibility check or automatic downstream repository discovery.
- **Protect credentials:** Keep real database connection strings, tokens, and passwords in environment variables. Do not commit `.env` files or production secrets.

## 15. Future improvements

Possible next steps, subject to implementation and testing, include:

- Add authentication and authorization for multi-user deployments.
- Expand compatibility coverage and add more schema-specific regression tests.
- Add a reviewed GitHub pull-request workflow for contract comparison.
- Improve consumer-manifest lifecycle management and ways to keep declared dependencies current.
- Add more export and comparison options based on developer feedback.

These are potential improvements, not features claimed as currently implemented.

## 16. Repository and deployment links

- **GitHub repository:** https://github.com/abhiramch018/API-Contract-Sentinel
- **Frontend:** https://apicontractsentinelfrontend.vercel.app
- **Backend health:** https://api-contract-sentinel-2d69.onrender.com/api/health

For a local run, follow [Run the project locally](#10-run-the-project-locally). For a hosted demonstration, open the frontend link and follow [How to run an analysis](#4-how-to-run-an-analysis--step-by-step).

---

**API Contract Sentinel — understand the change, inspect the impact, and make API releases with better visibility.**
