# API Contract Sentinel

**Find potentially breaking API changes before they surprise the applications that depend on them.**

API Contract Sentinel (API-CS) is a web-based API compatibility analysis tool. It compares an existing OpenAPI contract with a proposed version, identifies supported breaking changes using deterministic rules, and maps those findings against consumer dependencies supplied by the user. It then produces an explainable report that developers can review before releasing an API change.

| | |
|---|---|
| **Live application** | [apicontractsentinelfrontend.vercel.app](https://apicontractsentinelfrontend.vercel.app) |
| **Backend health** | [Check backend health](https://api-contract-sentinel-2d69.onrender.com/api/health) |
| **Repository** | [GitHub source code](https://github.com/abhiramch018/API-Contract-Sentinel) |
| **API contract format** | OpenAPI 3.0 and 3.1, JSON or YAML |

## The problem

A single API is often consumed by web frontends, mobile apps, internal services and external partners. If a release removes a response property or changes the type of `price`, the provider may consider the update complete while a consumer breaks.

A basic text diff shows that two documents differ, but not what each change means or who depends on it. API-CS answers three questions:

1. **What changed?** Compare the old and new contracts.
2. **Why does it matter?** Explain the affected endpoint or schema location and the potential consequence.
3. **Who might be affected?** Match breaking findings against known consumer dependencies.

## Features and functionality

- **Contract validation:** check each OpenAPI document before analysis.
- **Contract comparison:** detect supported breaking changes with deterministic rules.
- **Consumer impact analysis:** classify consumers as directly impacted, possibly impacted or with no known impact.
- **Explainable reports:** rule identifier, location, before/after values when available, impact and recommended action.
- **Dashboard:** compatibility and consumer-impact metrics, backend health, trends and recent analyses.
- **Analysis history:** reports are saved in MongoDB and can be reopened.
- **Guarded live validation:** disabled unless trusted security and target allowlists are configured.

## Technologies used

| Layer | Technologies |
|---|---|
| Frontend | React 18, TypeScript, Vite |
| Routing and server state | React Router, TanStack Query |
| UI and charts | Tailwind CSS, Lucide React, Recharts, Sonner |
| Backend | Node.js, Express, TypeScript |
| Validation and parsing | Zod, Swagger Parser, js-yaml |
| Database | MongoDB, Mongoose |
| Security middleware | CORS, Helmet, Multer, live-validation target policy |
| Testing | Vitest, Supertest |

## Application architecture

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

```text
API-CS/
├── Backend/src/
│   ├── controllers/ routes/ middleware/
│   ├── models/ repositories/ database/
│   ├── services/
│   │   ├── openapi/          # parse and validate contracts
│   │   ├── compatibility/    # compare and generate findings
│   │   ├── consumer-impact/  # match findings to consumers
│   │   ├── analysis/         # coordinate, explain, save
│   │   └── live-validation/  # guarded API checks
│   └── tests/
└── Frontend/src/
    ├── components/ layouts/ pages/
    └── hooks/ services/ types/ utils/
```

## Setup and installation

**Prerequisites:** Node.js, npm, Git and a MongoDB instance (local or hosted).

```bash
git clone https://github.com/abhiramch018/API-Contract-Sentinel.git
cd API-Contract-Sentinel
```

**Backend:**

```bash
cd API-CS/Backend
npm install
cp .env.example .env
```

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/api_contract_sentinel
NODE_ENV=development
LIVE_VALIDATION_ALLOWED_ORIGINS=
LIVE_VALIDATION_ALLOWED_PRIVATE_IPS=
LIVE_VALIDATION_TIMEOUT_MS=8000
LIVE_VALIDATION_MAX_RESPONSE_BYTES=1048576
```

**Frontend** (from the repository root):

```bash
cd API-CS/Frontend
npm install
cp .env.example .env
```

```env
VITE_API_BASE_URL=http://localhost:5000
```

## Running the application

Run each in its own terminal, starting from the repository root:

```bash
cd API-CS/Backend && npm run dev     # http://localhost:5000
```

```bash
cd API-CS/Frontend && npm run dev    # http://localhost:5173
```

The backend connects to MongoDB before it starts listening.

### Using the application

1. Open the app and select **New Analysis**.
2. Paste or upload the old and new OpenAPI documents, then **Validate** each.
3. Add consumer manifests, or `[]` if you have none.
4. Click **Run Contract Analysis** and review the results.
5. Reopen reports from **Analysis History**.

For a quick demo, click **Load Sample Specs**, then **Run Contract Analysis**.

## Screenshots

### Dashboard
![Dashboard](docs/screenshots/dashboard.png)

### New analysis
![New analysis input](docs/screenshots/analysis-input.png)

### Analysis results
![Analysis results](docs/screenshots/analysis-output.png)

## Example input and result

Shortened excerpts from the Accounts & Billing sample. Use **Load Sample Specs** for the full input.

**Old contract**, response properties of `GET /accounts/{id}`:

```json
{
  "accountTier": { "type": "string" },
  "legacyRegionCode": { "type": "string" }
}
```

**New contract**, where `legacyRegionCode` is gone:

```json
{
  "accountTier": { "type": "integer" }
}
```

**Consumer manifest** entry:

```json
{
  "consumerId": "web-portal",
  "name": "Customer Web Portal",
  "type": "FRONTEND",
  "dependencies": [
    { "method": "get", "path": "/accounts/{id}", "responseProperties": ["id", "accountTier", "legacyRegionCode"] }
  ]
}
```

**Changes detected in the full sample:**

| Change | Finding |
|---|---|
| `/accounts/{id}/invoices` removed | `PATH_REMOVED` |
| Required header `x-tenant-id` added | `REQUIRED_PARAMETER_ADDED` |
| `legacyRegionCode` removed | `RESPONSE_PROPERTY_REMOVED` |
| `accountTier` changed from string to integer | `RESPONSE_PROPERTY_TYPE_CHANGED` |
| Webhook request body made required | `REQUEST_BODY_REQUIRED` |
| `signingSecret` added as required | `REQUIRED_REQUEST_PROPERTY_ADDED` |

Example summary: 6 breaking changes and 4 consumers, of which 3 are directly and 1 possibly impacted.

## Compatibility rules

| Rule | Detects |
|---|---|
| `PATH_REMOVED` | A removed path |
| `OPERATION_REMOVED` | A removed HTTP operation |
| `REQUEST_PARAMETER_REQUIRED` | A parameter changed to required |
| `REQUIRED_PARAMETER_ADDED` | A new required parameter |
| `REQUEST_BODY_REQUIRED` | A request body changed to required |
| `REQUIRED_REQUEST_PROPERTY_ADDED` | A new or newly required request property |
| `RESPONSE_PROPERTY_REMOVED` | A removed response property |
| `RESPONSE_PROPERTY_TYPE_CHANGED` | An incompatible response property type |
| `RESPONSE_REMOVED` | A removed response status |
| `RESPONSE_MEDIA_TYPE_REMOVED` | A removed response media type |

Unsupported keywords, unresolved or external references and reference cycles are reported as diagnostics for manual review.

## AI development experience with CodeZero

As part of the Frigga Cloud assessment, I used **CodeZero (Code0)**, Frigga Cloud's VS Code extension, mainly during the initial understanding and planning stages of this project.

| Task | How I used CodeZero | Decision and outcome |
|---|---|---|
| **1. Workspace inspection** | Asked it to identify project files and technologies, check the Git state and recommend setup steps | Used this as the starting point for organizing the project |
| **2. Project structure planning** | Explored a maintainable MERN structure; it suggested an `API-CS` directory with separate modules | Organized the code into `API-CS/Backend` and `API-CS/Frontend` |
| **3. Technology and setup planning** | Used its planning guidance to establish a TypeScript-based MERN foundation | Adopted React and Vite for the frontend; Express, MongoDB and Mongoose for the backend |

**How it helped:** It gave me a clear starting architecture and helped me approach the assessment as a structured engineering project.

**What worked well:** Understanding the initial workspace and translating requirements into a development structure.

**Limits of my use:** I did not use its agent-assisted implementation and review workflows enough to evaluate them.

**Suggestion:** A guided workflow connecting repository exploration, architecture decisions, implementation tasks and verification commands would help developers move from understanding to execution.

## API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Server and MongoDB readiness |
| `POST` | `/api/openapi/validate` | Validate an OpenAPI document |
| `POST` | `/api/analyses` | Run and save an analysis |
| `GET` | `/api/analyses` | List saved analyses (paginated) |
| `GET` | `/api/analyses/:id` | Get one analysis |
| `POST` | `/api/live-validation/run` | Guarded live API validation |

## Testing

```bash
cd API-CS/Backend && npm test && npm run build
```

```bash
cd API-CS/Frontend && npm test && npm run lint && npm run build
```

Backend tests cover the analysis workflow, compatibility and consumer-impact engines, explanations, OpenAPI parser and live-validation security. Frontend tests include the API client.

## Limitations and security

- The analysis and validation endpoints have no authentication yet; do not expose them as a public multi-user service.
- Live validation stays disabled without server-side authentication and allowlisted target origins.
- Impact results depend on the manifests supplied. `NO_KNOWN_IMPACT` is not proof that a consumer is unaffected.
- Only the rules listed above are checked.
- There are no automatic pull-request checks.
- Keep secrets in environment variables and never commit `.env` files.

## Future improvements

- Authentication and authorization
- Wider compatibility coverage and regression tests
- A GitHub pull-request comparison workflow
- Better consumer-manifest management and export options
