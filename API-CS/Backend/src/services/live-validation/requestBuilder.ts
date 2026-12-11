import { resolveLocalObjectReference } from "./operationResolver";
import { validateValueAgainstSchema } from "./schemaValidator";
import type {
  LiveAuthenticationCredential,
  LiveCredential,
  LiveParameterValue,
  LiveScalar,
  LiveValidationConfig,
  PreparedLiveRequest,
  ResolvedLiveOperation,
  ResolvedParameter,
  LiveValidationDiagnostic,
} from "./types";
import { LiveValidationError } from "./types";

type JsonRecord = Record<string, unknown>;

const MAX_REQUEST_BODY_BYTES = 1_048_576;
const forbiddenHeaders = new Set([
  "accept-encoding",
  "content-type",
  "connection",
  "content-length",
  "cookie",
  "host",
  "keep-alive",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "authorization",
]);

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isParameterArray(value: LiveParameterValue): value is readonly LiveScalar[] {
  return Array.isArray(value);
}

function isLiveScalar(value: LiveParameterValue): value is LiveScalar {
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean";
}

function invalidRequest(path: string, message: string, code = "INVALID_REQUEST_CONFIGURATION"): never {
  throw new LiveValidationError(
    "INVALID_REQUEST_CONFIGURATION",
    "The live API request configuration is invalid.",
    400,
    [{ path, code, message }],
  );
}

function scalarText(value: string | number | boolean): string {
  return String(value);
}

function encodeSegment(value: string): string {
  try {
    return encodeURIComponent(value);
  } catch {
    invalidRequest("pathParameters", "A path parameter contains invalid Unicode.");
  }
}

function styleOf(parameter: ResolvedParameter): string {
  const configuredStyle = parameter.definition.style;
  if (configuredStyle !== undefined && typeof configuredStyle !== "string") {
    invalidRequest(`parameters.${parameter.name}.style`, "Parameter style must be a string.");
  }
  const style = typeof configuredStyle === "string" ? configuredStyle : undefined;
  if (parameter.location === "query") return style ?? "form";
  return style ?? "simple";
}

function validateParameterValue(
  parameter: ResolvedParameter,
  value: LiveParameterValue,
  diagnostics: LiveValidationDiagnostic[],
  document: LiveValidationConfig["specification"],
): void {
  if (parameter.definition.content !== undefined) {
    invalidRequest(
      `parameters.${parameter.name}.content`,
      "Content-based parameter serialization is not supported.",
      "UNSUPPORTED_PARAMETER_CONTENT",
    );
  }
  if (parameter.definition.schema === undefined) return;
  const result = validateValueAgainstSchema(
    value,
    parameter.definition.schema,
    document,
    `parameters.${parameter.name}`,
  );
  if (result.issues.length > 0) {
    invalidRequest(
      `parameters.${parameter.name}`,
      "A parameter value does not match its OpenAPI schema.",
      "PARAMETER_SCHEMA_MISMATCH",
    );
  }
  for (const warning of result.diagnostics) {
    diagnostics.push({
      code: warning.code,
      message: warning.message,
      path: warning.path,
      severity: "WARNING",
    });
  }
}

function serializeSimple(value: LiveParameterValue, explode: boolean): string {
  if (isParameterArray(value)) return value.map((item) => scalarText(item)).join(",");
  if (isRecord(value)) {
    return Object.entries(value)
      .map(([key, item]) =>
        explode ? `${key}=${scalarText(item)}` : `${key},${scalarText(item)}`,
      )
      .join(",");
  }
  if (isLiveScalar(value)) return scalarText(value);
  invalidRequest("parameters", "The parameter value could not be serialized.");
}

function coerceHeaderValue(value: string, schema: unknown): LiveParameterValue {
  if (!isRecord(schema)) return value;
  if (schema.type === "integer" && /^-?\d+$/.test(value)) return Number(value);
  if (schema.type === "number" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  if (schema.type === "boolean" && (value === "true" || value === "false")) {
    return value === "true";
  }
  if (schema.type === "array") return value.split(",");
  if (schema.type === "object") {
    invalidRequest(
      "headers",
      "Object-valued header parameter serialization is not supported.",
      "UNSUPPORTED_PARAMETER_STYLE",
    );
  }
  return value;
}

function appendQueryValue(
  query: URLSearchParams,
  name: string,
  value: LiveParameterValue,
  style: string,
  explode: boolean,
): void {
  if (style === "deepObject") {
    if (!isRecord(value) || !explode) {
      invalidRequest(`queryParameters.${name}`, "deepObject style requires an object and explode=true.");
    }
    for (const [key, nestedValue] of Object.entries(value)) {
      query.append(`${name}[${key}]`, scalarText(nestedValue));
    }
    return;
  }
  if (style === "form") {
    if (isParameterArray(value) && explode) {
      for (const item of value) query.append(name, scalarText(item));
    } else if (isRecord(value) && explode) {
      for (const [key, item] of Object.entries(value)) query.append(key, scalarText(item));
    } else {
      query.append(name, serializeSimple(value, false));
    }
    return;
  }
  if (style === "spaceDelimited" || style === "pipeDelimited") {
    if (!isParameterArray(value) || explode) {
      invalidRequest(
        `queryParameters.${name}`,
        `${style} style requires an array and explode=false.`,
        "UNSUPPORTED_PARAMETER_STYLE",
      );
    }
    query.append(name, value.map(scalarText).join(style === "spaceDelimited" ? " " : "|"));
    return;
  }
  invalidRequest(
    `queryParameters.${name}`,
    `Query parameter style '${style}' is not supported.`,
    "UNSUPPORTED_PARAMETER_STYLE",
  );
}

function serializePathValue(value: LiveParameterValue, explode: boolean): string {
  if (isParameterArray(value)) return value.map((item) => encodeSegment(scalarText(item))).join(",");
  if (isRecord(value)) {
    return Object.entries(value)
      .map(([key, item]) =>
        explode
          ? `${encodeSegment(key)}=${encodeSegment(scalarText(item))}`
          : `${encodeSegment(key)},${encodeSegment(scalarText(item))}`,
      )
      .join(",");
  }
  if (isLiveScalar(value)) return encodeSegment(scalarText(value));
  invalidRequest("pathParameters", "The path parameter value could not be serialized.");
}

function parseSecurity(
  config: LiveValidationConfig,
  operation: ResolvedLiveOperation,
): { headers: Record<string, string>; query: Array<[string, string]> } {
  const rawSecurity = operation.operation.security ?? config.specification.security;
  if (rawSecurity === undefined) {
    if (Object.keys(config.credentials).length > 0) {
      invalidRequest("credentials", "Credentials were supplied, but the operation declares no security schemes.");
    }
    return { headers: {}, query: [] };
  }
  if (!Array.isArray(rawSecurity)) invalidRequest("security", "OpenAPI security requirements must be an array.");
  if (rawSecurity.length === 0) {
    if (Object.keys(config.credentials).length > 0) {
      invalidRequest("credentials", "Credentials were supplied, but the operation declares no security schemes.");
    }
    return { headers: {}, query: [] };
  }

  const schemes = isRecord(config.specification.components)
    ? config.specification.components.securitySchemes
    : undefined;
  let unsupportedSchemeFound = false;
  let anonymousRequirementFound = false;

  for (const [requirementIndex, rawRequirement] of rawSecurity.entries()) {
    if (!isRecord(rawRequirement)) {
      invalidRequest(`security[${requirementIndex}]`, "Security requirement must be an object.");
    }
    const requirementEntries = Object.entries(rawRequirement).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
    if (requirementEntries.length === 0) {
      if (Object.keys(config.credentials).length === 0) {
        return { headers: {}, query: [] };
      }
      anonymousRequirementFound = true;
      continue;
    }
    const selectedHeaders: Record<string, string> = {};
    const selectedQuery: Array<[string, string]> = [];
    let applicable = true;

    for (const [schemeName] of requirementEntries) {
      const rawScheme = isRecord(schemes) ? schemes[schemeName] : undefined;
      if (rawScheme === undefined) {
        invalidRequest(`components.securitySchemes.${schemeName}`, "The security scheme is missing.");
      }
      const scheme = resolveLocalObjectReference(
        rawScheme,
        config.specification,
        `components.securitySchemes.${schemeName}`,
      );
      const credential = config.credentials[schemeName];
      const httpScheme =
        typeof scheme.scheme === "string" ? scheme.scheme.toLowerCase() : undefined;
      if (typeof scheme.type !== "string") {
        invalidRequest(`components.securitySchemes.${schemeName}.type`, "The security scheme type is invalid.");
      }
      if (scheme.type === "apiKey") {
        if (
          typeof scheme.name !== "string" ||
          (scheme.in !== "header" && scheme.in !== "query")
        ) {
          unsupportedSchemeFound = true;
          applicable = false;
          continue;
        }
        if (typeof credential !== "string") {
          applicable = false;
          continue;
        }
        if (scheme.in === "header") {
          const headerName = scheme.name.toLowerCase();
          validateHeaderName(scheme.name, `credentials.${schemeName}`);
          if (forbiddenHeaders.has(headerName)) {
            invalidRequest(`components.securitySchemes.${schemeName}`, "The API key header is not permitted.");
          }
          selectedHeaders[scheme.name] = credential;
        } else {
          selectedQuery.push([scheme.name, credential]);
        }
        continue;
      }

      if (scheme.type === "http" && httpScheme === "bearer") {
        if (typeof credential !== "string") {
          applicable = false;
          continue;
        }
        if (!/^[A-Za-z0-9\-._~+/]+=*$/.test(credential)) {
          invalidRequest("credentials", "The bearer token contains unsupported characters.");
        }
        selectedHeaders.authorization = `Bearer ${credential}`;
        continue;
      }
      if (scheme.type === "http" && httpScheme === "basic") {
        if (!isAuthenticationCredential(credential) || credential.username.includes(":")) {
          applicable = false;
          continue;
        }
        const encoded = Buffer.from(
          `${credential.username}:${credential.password}`,
          "utf8",
        ).toString("base64");
        selectedHeaders.authorization = `Basic ${encoded}`;
        continue;
      }

      unsupportedSchemeFound = true;
      applicable = false;
    }

    if (applicable) {
      const unusedCredentials = Object.keys(config.credentials).filter(
        (name) => !Object.hasOwn(rawRequirement, name),
      );
      if (unusedCredentials.length === 0) {
        return { headers: selectedHeaders, query: selectedQuery };
      }
    }
  }

  if (anonymousRequirementFound) {
    invalidRequest("credentials", "Credentials were supplied but are not used by an allowed security requirement.");
  }
  if (unsupportedSchemeFound) {
    throw new LiveValidationError(
      "UNSUPPORTED_AUTH_CONFIGURATION",
      "The operation requires an authentication scheme that live validation does not support.",
      400,
    );
  }
  throw new LiveValidationError(
    "MISSING_AUTHENTICATION",
    "Credentials for an allowed OpenAPI security requirement were not provided.",
    400,
  );
}

function isAuthenticationCredential(value: LiveCredential | undefined): value is LiveAuthenticationCredential {
  return value !== undefined && typeof value !== "string";
}

function validateHeaderName(name: string, path: string): void {
  if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) {
    invalidRequest(path, "Header name contains invalid characters.", "HEADER_INJECTION");
  }
}

function validateHeaderValue(value: string, path: string): void {
  if (!/^[\t\x20-\x7e\x80-\xff]*$/.test(value)) {
    invalidRequest(path, "Header value contains characters that are invalid for HTTP.", "HEADER_INJECTION");
  }
}

function securityContentTypeMatches(declared: string, requested: string): boolean {
  const normalize = (value: string): string => value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const pattern = normalize(declared);
  const actual = normalize(requested);
  if (pattern === actual) return true;
  const [patternType, patternSubtype] = pattern.split("/");
  const [actualType, actualSubtype] = actual.split("/");
  return (
    (patternType === "*" || patternType === actualType) &&
    (patternSubtype === "*" ||
      patternSubtype === actualSubtype ||
      (patternSubtype?.startsWith("*+") === true &&
        actualSubtype?.endsWith(patternSubtype.slice(1)) === true))
  );
}

function chooseRequestContentType(
  requestBody: JsonRecord,
  requestedType: string | undefined,
): { mediaType: string; schema: unknown } {
  const content = isRecord(requestBody.content) ? requestBody.content : undefined;
  if (!content || Object.keys(content).length === 0) {
    invalidRequest("requestBody.content", "The operation has no usable request-body content definition.");
  }
  const declared = Object.keys(content).sort();
  let selected = requestedType
    ? declared.find((mediaType) => securityContentTypeMatches(mediaType, requestedType))
    : declared.find((mediaType) => mediaType.toLowerCase() === "application/json") ??
      declared.find((mediaType) => mediaType.toLowerCase().endsWith("+json")) ??
      (declared.length === 1 ? declared[0] : undefined);
  if (!selected) {
    invalidRequest(
      "requestContentType",
      "Select a supported request content type declared by the OpenAPI operation.",
      "UNSUPPORTED_REQUEST_MEDIA_TYPE",
    );
  }
  const media = content[selected];
  if (!isRecord(media)) invalidRequest(`requestBody.content.${selected}`, "The request media definition is invalid.");
  if (!isJsonMediaType(selected) && !selected.toLowerCase().startsWith("text/")) {
    invalidRequest(
      "requestContentType",
      "Only JSON and text request bodies are supported.",
      "UNSUPPORTED_REQUEST_MEDIA_TYPE",
    );
  }
  return { mediaType: selected, schema: media.schema };
}

function isJsonMediaType(value: string): boolean {
  const mediaType = value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json" || mediaType.endsWith("+json");
}

function buildPath(
  config: LiveValidationConfig,
  operation: ResolvedLiveOperation,
  diagnostics: LiveValidationDiagnostic[],
): string {
  const declaredParameters = [...operation.parameters.values()].filter(
    (parameter) => parameter.location === "path",
  );
  const allowedNames = new Set(declaredParameters.map((parameter) => parameter.name));
  for (const name of Object.keys(config.pathParameters)) {
    if (!allowedNames.has(name)) invalidRequest(`pathParameters.${name}`, "Unknown path parameter.");
  }

  let path = operation.path;
  for (const parameter of declaredParameters) {
    const value = config.pathParameters[parameter.name];
    if (value === undefined) {
      invalidRequest(
        `pathParameters.${parameter.name}`,
        parameter.required ? "A required path parameter is missing." : "Path parameters must have a value.",
        "MISSING_REQUIRED_PARAMETER",
      );
    }
    validateParameterValue(parameter, value, diagnostics, config.specification);
    const style = styleOf(parameter);
    if (style !== "simple") {
      invalidRequest(
        `parameters.${parameter.name}.style`,
        `Path parameter style '${style}' is not supported.`,
        "UNSUPPORTED_PARAMETER_STYLE",
      );
    }
    const explode = parameter.definition.explode === true;
    const encoded = serializePathValue(value, explode);
    path = path.replaceAll(`{${parameter.name}}`, encoded);
  }
  return path;
}

function buildQuery(
  config: LiveValidationConfig,
  operation: ResolvedLiveOperation,
  securityQuery: readonly [string, string][],
  diagnostics: LiveValidationDiagnostic[],
): URLSearchParams {
  const parameters = [...operation.parameters.values()].filter(
    (parameter) => parameter.location === "query",
  );
  const declaredNames = new Set(parameters.map((parameter) => parameter.name));
  for (const name of Object.keys(config.queryParameters)) {
    if (!declaredNames.has(name)) {
      invalidRequest(`queryParameters.${name}`, "Unknown query parameter.");
    }
  }
  const query = new URLSearchParams();
  for (const parameter of parameters) {
    const value = config.queryParameters[parameter.name];
    if (value === undefined) {
      if (parameter.required) {
        invalidRequest(
          `queryParameters.${parameter.name}`,
          "A required query parameter is missing.",
          "MISSING_REQUIRED_PARAMETER",
        );
      }
      continue;
    }
    validateParameterValue(parameter, value, diagnostics, config.specification);
    if (parameter.definition.allowReserved === true) {
      invalidRequest(
        `parameters.${parameter.name}.allowReserved`,
        "allowReserved query serialization is not supported.",
        "UNSUPPORTED_PARAMETER_STYLE",
      );
    }
    const style = styleOf(parameter);
    const explode = parameter.definition.explode === undefined
      ? style === "form"
      : parameter.definition.explode === true;
    appendQueryValue(query, parameter.name, value, style, explode);
  }
  for (const [name, value] of securityQuery) {
    if (query.has(name)) {
      invalidRequest("credentials", "An API key conflicts with a configured query parameter.");
    }
    query.append(name, value);
  }
  return query;
}

function buildHeaders(
  config: LiveValidationConfig,
  operation: ResolvedLiveOperation,
  securityHeaders: Readonly<Record<string, string>>,
  contentType: string | undefined,
  diagnostics: LiveValidationDiagnostic[],
): Record<string, string> {
  const headers: Record<string, string> = {};
  const lowerNames = new Set<string>();
  const declaredCookies = new Set(
    [...operation.parameters.values()]
      .filter((parameter) => parameter.location === "cookie")
      .map((parameter) => parameter.name),
  );
  for (const name of Object.keys(config.cookieParameters)) {
    if (!declaredCookies.has(name)) {
      invalidRequest(`cookieParameters.${name}`, "Unknown cookie parameter.");
    }
  }

  for (const [name, value] of Object.entries(config.headers)) {
    validateHeaderName(name, `headers.${name}`);
    validateHeaderValue(value, `headers.${name}`);
    const normalized = name.toLowerCase();
    if (forbiddenHeaders.has(normalized)) {
      invalidRequest(`headers.${name}`, "This header is managed by the live validation transport.");
    }
    headers[name] = value;
    lowerNames.add(normalized);
  }

  for (const parameter of operation.parameters.values()) {
    if (parameter.location !== "header" && parameter.location !== "cookie") continue;
    if (parameter.location === "cookie") {
      if (styleOf(parameter) !== "form") {
        invalidRequest(
          `parameters.${parameter.name}.style`,
          "Only form serialization is supported for cookie parameters.",
          "UNSUPPORTED_PARAMETER_STYLE",
        );
      }
      const value = config.cookieParameters[parameter.name];
      if (value === undefined) {
        if (parameter.required) {
          invalidRequest(
            `cookieParameters.${parameter.name}`,
            "A required cookie parameter is missing.",
            "MISSING_REQUIRED_PARAMETER",
          );
        }
        continue;
      }
      if (!isLiveScalar(value)) {
        invalidRequest(
          `cookieParameters.${parameter.name}`,
          "Only scalar cookie parameters are supported.",
          "UNSUPPORTED_PARAMETER_STYLE",
        );
      }
      validateParameterValue(parameter, value, diagnostics, config.specification);
      const cookie = `${encodeURIComponent(parameter.name)}=${encodeURIComponent(scalarText(value))}`;
      headers.Cookie = headers.Cookie ? `${headers.Cookie}; ${cookie}` : cookie;
      lowerNames.add("cookie");
      continue;
    }

    const value = Object.entries(config.headers).find(
      ([name]) => parameter.location === "header" && name.toLowerCase() === parameter.name.toLowerCase(),
    )?.[1];
    if (value === undefined) {
      if (parameter.required) {
        invalidRequest(
          `headers.${parameter.name}`,
          "A required request header is missing.",
          "MISSING_REQUIRED_PARAMETER",
        );
      }
      continue;
    }
    if (styleOf(parameter) !== "simple") {
      invalidRequest(
        `parameters.${parameter.name}.style`,
        "Only simple serialization is supported for header parameters.",
        "UNSUPPORTED_PARAMETER_STYLE",
      );
    }
    const parameterValue = coerceHeaderValue(value, parameter.definition.schema);
    validateParameterValue(parameter, parameterValue, diagnostics, config.specification);
  }

  for (const [name, value] of Object.entries(securityHeaders)) {
    const normalized = name.toLowerCase();
    if (lowerNames.has(normalized)) {
      invalidRequest("headers", "A configured header conflicts with OpenAPI authentication.");
    }
    validateHeaderValue(value, `credentials.${name}`);
    headers[name] = value;
    lowerNames.add(normalized);
  }

  const declaredAcceptTypes = getExpectedMediaTypes(operation.responses);
  if (declaredAcceptTypes.length > 0 && !lowerNames.has("accept")) {
    headers.Accept = declaredAcceptTypes.join(", ");
  }
  if (contentType) headers["Content-Type"] = contentType;
  const headerBytes = Object.entries(headers).reduce(
    (total, [name, value]) => total + Buffer.byteLength(name) + Buffer.byteLength(value) + 4,
    0,
  );
  if (headerBytes > 16_384) {
    invalidRequest("headers", "The configured request headers exceed the 16 KB limit.");
  }
  return headers;
}

function getExpectedMediaTypes(responses: JsonRecord): string[] {
  const mediaTypes = new Set<string>();
  for (const response of Object.values(responses)) {
    if (!isRecord(response) || !isRecord(response.content)) continue;
    for (const mediaType of Object.keys(response.content)) mediaTypes.add(mediaType);
  }
  return [...mediaTypes].sort();
}

function bodyForRequest(
  config: LiveValidationConfig,
  operation: ResolvedLiveOperation,
  diagnostics: LiveValidationDiagnostic[],
): { body?: Buffer; contentType?: string } {
  const hasBody = Object.hasOwn(config, "body");
  const requestBody = operation.requestBody;
  if (!requestBody) {
    if (hasBody || config.requestContentType) {
      invalidRequest("body", "The selected operation does not define a request body.");
    }
    return {};
  }
  if (["get", "head", "options"].includes(operation.method) && hasBody) {
    invalidRequest("body", "Request bodies are not sent for GET, HEAD, or OPTIONS operations.");
  }
  if (requestBody.required === true && !hasBody) {
    invalidRequest("body", "A request body is required by the OpenAPI operation.", "MISSING_REQUEST_BODY");
  }
  if (!hasBody) {
    if (config.requestContentType) {
      invalidRequest("requestContentType", "A request content type requires a request body.");
    }
    return {};
  }

  const selected = chooseRequestContentType(requestBody, config.requestContentType);
  if (selected.schema !== undefined) {
    const result = validateValueAgainstSchema(
      config.body,
      selected.schema,
      config.specification,
      "$requestBody",
    );
    if (result.issues.length > 0) {
      invalidRequest("body", "The request body does not match its OpenAPI schema.", "REQUEST_BODY_SCHEMA_MISMATCH");
    }
    diagnostics.push(
      ...result.diagnostics.map((warning) => ({
        code: warning.code,
        message: warning.message,
        path: warning.path,
        severity: "WARNING" as const,
      })),
    );
  }

  if (isJsonMediaType(selected.mediaType)) {
    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(config.body);
    } catch {
      invalidRequest("body", "The request body could not be serialized as JSON.");
    }
    if (serialized === undefined) {
      invalidRequest("body", "The request body could not be serialized as JSON.");
    }
    const body = Buffer.from(serialized, "utf8");
    if (body.byteLength > MAX_REQUEST_BODY_BYTES) {
      invalidRequest("body", "The configured request body exceeds the 1 MB limit.", "REQUEST_BODY_TOO_LARGE");
    }
    return { body, contentType: selected.mediaType };
  }
  if (typeof config.body !== "string") {
    invalidRequest("body", "Text request bodies must be strings.");
  }
  const body = Buffer.from(config.body, "utf8");
  if (body.byteLength > MAX_REQUEST_BODY_BYTES) {
    invalidRequest("body", "The configured request body exceeds the 1 MB limit.", "REQUEST_BODY_TOO_LARGE");
  }
  return { body, contentType: selected.mediaType };
}

export function buildLiveRequest(
  config: LiveValidationConfig,
  operation: ResolvedLiveOperation,
): PreparedLiveRequest {
  if (config.method === "get" || config.method === "head" || config.method === "options") {
    if (Object.hasOwn(config, "body")) {
      invalidRequest("body", "Request bodies are not sent for GET, HEAD, or OPTIONS operations.");
    }
  }
  const diagnostics: LiveValidationDiagnostic[] = [];
  const security = parseSecurity(config, operation);
  const renderedPath = buildPath(config, operation, diagnostics);
  const query = buildQuery(config, operation, security.query, diagnostics);
  const body = bodyForRequest(config, operation, diagnostics);
  const headers = buildHeaders(config, operation, security.headers, body.contentType, diagnostics);
  let url: URL;
  try {
    url = new URL(config.baseUrl);
  } catch {
    invalidRequest("baseUrl", "The target URL is malformed.");
  }
  if (
    url.protocol === "http:" &&
    (Object.keys(security.headers).length > 0 || security.query.length > 0)
  ) {
    invalidRequest(
      "baseUrl",
      "OpenAPI authentication credentials require an HTTPS target.",
      "INSECURE_AUTH_TRANSPORT",
    );
  }
  const basePath = url.pathname.replace(/\/+$/, "");
  url.pathname = `${basePath}${renderedPath}`;
  url.search = query.toString();
  url.hash = "";
  if (Buffer.byteLength(`${url.pathname}${url.search}`) > 16_384) {
    invalidRequest("queryParameters", "The configured request URL exceeds the 16 KB limit.");
  }

  return {
    url,
    headers,
    ...(body.body ? { body: body.body } : {}),
    diagnostics,
  };
}
