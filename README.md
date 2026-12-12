# API Contract Sentinel

**Find potentially breaking API changes before they surprise the applications that depend on them.**

API Contract Sentinel (API-CS) compares an existing OpenAPI contract with a proposed version, identifies supported breaking changes using deterministic rules, and shows which declared consumers may be affected.

**[Live app](https://apicontractsentinelfrontend.vercel.app)** · **[Backend health](https://api-contract-sentinel-2d69.onrender.com/api/health)** · **[Source code](https://github.com/abhiramch018/API-Contract-Sentinel)**

| Layer | Technologies |
|---|---|
| Frontend | React 18, TypeScript, Vite, TanStack Query, Tailwind CSS, Recharts |
| Backend | Node.js, Express, TypeScript, Zod, Swagger Parser |
| Database | MongoDB, Mongoose |
| Testing | Vitest, Supertest |

## The problem

One API often serves web apps, mobile apps, internal services and partners. Removing a response field or changing its type can break them. A text diff shows that two files differ, but not what that means for consumers.

API-CS answers three questions before release:

1. **What changed?** Compares the old and new contracts.
2. **Why does it matter?** Explains each finding, its location and a recommended action.
3. **Who might be affected?** Matches breaking changes against consumer manifests you supply.

## Screenshots

### Dashboard
![Dashboard](docs/screenshots/dashboard.png)

### New analysis
![New analysis input](docs/screenshots/analysis-input.png)

### Results
![Analysis results](docs/screenshots/analysis-output.png)

## Try it in one minute

1. Open the [live app](https://apicontractsentinelfrontend.vercel.app) and select **New Analysis**.
2. Click **Load Sample Specs**.
3. Click **Run Contract Analysis**.
4. Review the findings and consumer impact. Saved reports are in **Analysis History**.

To use your own data, paste or upload two OpenAPI 3.0/3.1 files (JSON or YAML) and a consumer manifest array, or `[]` if you have none.

### Sample result

The bundled Accounts & Billing sample illustrates these changes:

| Change | Finding |
|---|---|
| `/accounts/{id}/invoices` removed | `PATH_REMOVED` |
| Required header `x-tenant-id` added | `REQUIRED_PARAMETER_ADDED` |
| Response property `legacyRegionCode` removed | `RESPONSE_PROPERTY_REMOVED` |
| `accountTier` changed from string to integer | `RESPONSE_PROPERTY_TYPE_CHANGED` |
| Webhook request body made required | `REQUEST_BODY_REQUIRED` |
| Required property `signingSecret` added | `REQUIRED_REQUEST_PROPERTY_ADDED` |

Example summary: 6 breaking changes and 4 consumers, of which 3 are directly and 1 possibly impacted.

A consumer manifest entry looks like this:

```json
{
  "consumerId": "web-portal",
  "name": "Customer Web Portal",
  "type": "FRONTEND",
  "dependencies": [
    { "method": "get", "path": "/accounts/{id}", "responseProperties": ["id", "accountTier"] }
  ]
}
```

## How I used CodeZero

I used CodeZero (Code0), Frigga Cloud's VS Code extension, mainly in the initial understanding and planning stages.

| Task | How I used it | Outcome |
|---|---|---|
| Workspace inspection | Asked it to identify project files, technologies, Git state and setup steps | Used as the starting point for organizing the project |
| Project structure planning | Explored a maintainable MERN structure | Separated the code into `API-CS/Backend` and `API-CS/Frontend` |
| Technology and setup planning | Planned a TypeScript-based MERN foundation | React and Vite on the frontend; Express, MongoDB and Mongoose on the backend |

**How it helped:** It gave me a clear starting architecture before I began building features.

**What worked well:** Understanding the initial workspace and turning requirements into a development structure.

**Limits of my use:** I did not use its agent-assisted implementation or review workflows enough to evaluate them.

**Suggestion:** A guided flow linking repository exploration, architecture decisions, tasks and verification commands would help developers move from understanding to execution.

## Supported compatibility rules

| Rule | Detects |
|---|---|
| `PATH_REMOVED` / `OPERATION_REMOVED` | A removed path or HTTP operation |
| `REQUEST_PARAMETER_REQUIRED` / `REQUIRED_PARAMETER_ADDED` | A parameter made required, or a new required one |
| `REQUEST_BODY_REQUIRED` / `REQUIRED_REQUEST_PROPERTY_ADDED` | New request body requirements |
| `RESPONSE_PROPERTY_REMOVED` / `RESPONSE_PROPERTY_TYPE_CHANGED` | A removed or retyped response property |
| `RESPONSE_REMOVED` / `RESPONSE_MEDIA_TYPE_REMOVED` | A removed status code or media type |

Constructs that cannot be fully analyzed are reported as diagnostics for manual review.

**Consumer impact levels:** `DIRECT_IMPACT`, `POSSIBLE_IMPACT` and `NO_KNOWN_IMPACT`.

## Architecture

```mermaid
flowchart TD
    A[OpenAPI contracts and consumer manifests] --> B[React frontend]
    B --> C[Express API and validation]
    C --> D[Compatibility engine]
    D --> E[Consumer impact engine]
    E --> F[Rule-based explanations]
    F --> G[(MongoDB)]
    G --> H[Results and history]
```

## Project structure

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

## Run locally

You need Node.js, npm, Git and a MongoDB instance.

```bash
git clone https://github.com/abhiramch018/API-Contract-Sentinel.git
cd API-Contract-Sentinel
```

**Backend** (port 5000):

```bash
cd API-CS/Backend
npm install
cp .env.example .env   # set MONGODB_URI
npm run dev
```

**Frontend** (port 5173), in a second terminal from the repository root:

```bash
cd API-CS/Frontend
npm install
cp .env.example .env   # set VITE_API_BASE_URL=http://localhost:5000
npm run dev
```

## API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Server and database status |
| `POST` | `/api/openapi/validate` | Validate an OpenAPI document |
| `POST` | `/api/analyses` | Run and save an analysis |
| `GET` | `/api/analyses` | List saved analyses |
| `GET` | `/api/analyses/:id` | Get one analysis |
| `POST` | `/api/live-validation/run` | Guarded live API validation |

## Testing

Run `npm test` and `npm run build` in both `Backend` and `Frontend`, plus `npm run lint` in `Frontend`.

## Limitations

- The analysis and validation endpoints have no authentication yet, so this is not ready as a public multi-user service.
- Live validation is disabled unless server-side authentication and allowed target origins are configured.
- Impact results depend on the manifests supplied; undeclared consumers are not discovered.
- Only the rules listed above are checked, not every OpenAPI change.

## Future improvements

- Authentication and authorization
- Wider compatibility coverage
- GitHub pull request checks
