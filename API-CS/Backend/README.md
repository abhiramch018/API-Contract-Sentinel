# API-CS Backend

## Local startup

MongoDB is required for startup and analysis persistence. Configure `MONGODB_URI`
in the local, git-ignored `.env` file, then run:

```powershell
npm install
npm run build
npm test
npm run dev
```

The server does not listen if it cannot establish the MongoDB connection. The
public health route reports server availability separately from database
readiness and returns HTTP 503 while MongoDB is disconnected.

## Core analysis API

### `POST /api/analyses`

Send a JSON body containing two OpenAPI documents and consumer manifests:

```json
{
  "oldSpecification": {
    "openapi": "3.1.0",
    "info": { "title": "Accounts", "version": "1.0.0" },
    "paths": {}
  },
  "newSpecification": {
    "openapi": "3.1.0",
    "info": { "title": "Accounts", "version": "2.0.0" },
    "paths": {}
  },
  "consumerManifests": [
    {
      "consumerId": "web",
      "name": "Web application",
      "type": "FRONTEND",
      "dependencies": [
        { "method": "get", "path": "/accounts/{id}", "responseProperties": ["id"] }
      ]
    }
  ]
}
```

`consumerManifests` uses the existing consumer contract: `consumerId`, `name`,
`type` (`FRONTEND`, `MOBILE`, `BACKEND`, or `EXTERNAL_PARTNER`), and
`dependencies`. Each dependency requires `method` and `path`; optional fields
include request parameters/properties, response properties, status code, and
media type. The existing manifest validator also rejects duplicate consumer
IDs and invalid/duplicate dependencies.

Successful creation returns HTTP 201 with `analysisId`, a summary,
`compatibilityReport`, `consumerImpactReport`, `aiStatus`, sanitized
`aiDiagnostics`, `createdAt`, and `aiExplanation` only when generated. AI
failure does not discard or prevent persistence of deterministic results.

### `GET /api/analyses/:id`

Returns the stored analysis, or a structured 400 for an invalid ObjectId and
404 when no analysis exists.

### `GET /api/analyses?page=1&limit=20`

Returns recent analysis summaries and pagination metadata. `limit` is capped
at 100. List responses omit compatibility reports, consumer impact reports,
and AI explanations; specification documents are not stored.

## Prototype security boundary

The analysis create, detail, and list endpoints currently have no application
authentication or authorization integration. Do not expose them to the public
internet until trusted authentication and authorization are added. The
OpenAPI validation endpoint is also unauthenticated. Live validation and AI
explanation routes remain fail-closed unless trusted server-side access
middleware is configured; do not make those routes public to enable them.

Analysis reports sent to AI are generated inside the server workflow. Do not
add an API that accepts client-provided deterministic reports as trusted
analysis evidence.

## Configuration

`MONGODB_URI` is required. AI remains disabled unless `AI_ENABLED=true` and the
OpenRouter settings in `.env.example` are configured. Live validation remains
disabled until its allowlist and trusted security middleware are configured.
