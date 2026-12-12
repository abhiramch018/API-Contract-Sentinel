import { AiExplanationError } from "./aiErrors";
import type {
  AiExplanationProvider,
  AiInferenceRequest,
  AiInferenceResult,
  AiResponseFormat,
} from "./aiProvider";
import { logInfo, logWarn } from "../../utils/logger";

const MAX_SUCCESS_RESPONSE_BYTES = 256 * 1024;
const MAX_PROVIDER_ERROR_BYTES = 16 * 1024;
const MAX_RETRY_DELAY_MS = 2_000;
const MODEL_ID_PATTERN = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._:/-]+$/;

export interface OpenRouterAiProviderOptions {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
}

interface ProviderErrorInfo {
  code?: string;
  message?: string;
}

interface AttemptResult {
  result?: AiInferenceResult;
  retryAfterMs?: number;
  fallbackResponseFormat?: AiResponseFormat | null;
}

function isValidModelId(model: string): boolean {
  return model.length >= 3 && model.length <= 200 && MODEL_ID_PATTERN.test(model);
}

function serializeResponseFormat(format: AiResponseFormat | undefined): Record<string, unknown> | undefined {
  if (!format) return undefined;
  if (format.type === "json_object") {
    return { type: "json_object" };
  }
  return {
    type: "json_schema",
    json_schema: {
      name: format.jsonSchema.name,
      strict: format.jsonSchema.strict,
      schema: format.jsonSchema.schema,
    },
  };
}

function isUnsupportedResponseFormatError(status: number, info: ProviderErrorInfo): boolean {
  if (status !== 400 && status !== 422) return false;
  const text = `${info.code ?? ""} ${info.message ?? ""}`.toLowerCase();
  return (
    text.includes("response_format") ||
    text.includes("json_schema") ||
    text.includes("structured output") ||
    text.includes("structured_outputs")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validatedEndpoint(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AiExplanationError("AI_CONFIGURATION_INVALID");
  }
  if (
    url.protocol !== "https:" ||
    url.hostname !== "openrouter.ai" ||
    url.port ||
    url.username ||
    url.password ||
    url.pathname.replace(/\/+$/, "") !== "/api/v1" ||
    url.search ||
    url.hash
  ) {
    throw new AiExplanationError("AI_CONFIGURATION_INVALID");
  }
  url.pathname = "/api/v1/chat/completions";
  return url.toString();
}

function decodeErrorInfo(text: string): ProviderErrorInfo {
  try {
    const body: unknown = JSON.parse(text);
    if (!isRecord(body) || !isRecord(body.error)) return {};
    return {
      ...(typeof body.error.code === "string" ? { code: body.error.code } : {}),
      ...(typeof body.error.message === "string" ? { message: body.error.message.slice(0, 2_000) } : {}),
    };
  } catch {
    return {};
  }
}

async function readBoundedBody(
  response: Response,
  maximumBytes: number,
): Promise<{ text: string; exceeded: boolean }> {
  const contentLength = response.headers.get("content-length");
  if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > maximumBytes) {
    await response.body?.cancel().catch(() => undefined);
    return { text: "", exceeded: true };
  }
  if (!response.body) return { text: "", exceeded: false };

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maximumBytes) {
        await reader.cancel().catch(() => undefined);
        return { text: "", exceeded: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), exceeded: false };
  } catch {
    throw new AiExplanationError("AI_INVALID_PROVIDER_RESPONSE");
  }
}

function isQuotaFailure(info: ProviderErrorInfo): boolean {
  const text = `${info.code ?? ""} ${info.message ?? ""}`.toLowerCase();
  return text.includes("quota") || text.includes("insufficient_quota") || text.includes("billing");
}

function isFreeModelUnavailable(info: ProviderErrorInfo): boolean {
  const text = `${info.code ?? ""} ${info.message ?? ""}`.toLowerCase();
  return (
    text.includes("no endpoints found") ||
    text.includes("no providers available") ||
    text.includes("no provider available") ||
    text.includes("no free models") ||
    text.includes("model not found") ||
    text.includes("model unavailable")
  );
}

function providerFailure(status: number, info: ProviderErrorInfo): AiExplanationError {
  if (status === 401) return new AiExplanationError("AI_AUTHENTICATION_FAILED");
  if (status === 403) return new AiExplanationError("AI_AUTHORIZATION_FAILED");
  if (status === 404 || isFreeModelUnavailable(info)) {
    return new AiExplanationError("AI_MODEL_UNAVAILABLE");
  }
  if (status === 402 || (status === 429 && isQuotaFailure(info))) {
    return new AiExplanationError("AI_QUOTA_EXCEEDED");
  }
  if (status === 408) return new AiExplanationError("AI_REQUEST_TIMEOUT");
  if (status === 429) return new AiExplanationError("AI_RATE_LIMITED");
  if (status >= 500) return new AiExplanationError("AI_PROVIDER_UNAVAILABLE");
  return new AiExplanationError("AI_INVALID_PROVIDER_RESPONSE");
}

function retryDelay(response: Response, attempt: number): number | undefined {
  if (attempt > 0) return undefined;
  const retryAfter = response.headers.get("retry-after");
  let requestedDelay: number | undefined;
  if (retryAfter && /^\d+(?:\.\d+)?$/.test(retryAfter)) {
    requestedDelay = Number(retryAfter) * 1_000;
  } else if (retryAfter) {
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) requestedDelay = Math.max(0, retryAt - Date.now());
  }
  const delay = requestedDelay ?? 200 * 2 ** attempt;
  return delay <= MAX_RETRY_DELAY_MS ? delay : undefined;
}

function defaultSleep(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiExplanationError("AI_REQUEST_ABORTED"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      reject(new AiExplanationError("AI_REQUEST_ABORTED"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForRetry(
  milliseconds: number,
  signal: AbortSignal | undefined,
  sleep: (delay: number, signal?: AbortSignal) => Promise<void>,
): Promise<void> {
  if (signal?.aborted) return Promise.reject(new AiExplanationError("AI_REQUEST_ABORTED"));
  let pendingSleep: Promise<void>;
  try {
    pendingSleep = sleep(milliseconds, signal);
  } catch {
    return Promise.reject(new AiExplanationError("AI_NETWORK_FAILURE"));
  }
  if (!signal) {
    return pendingSleep.catch(() => {
      throw new AiExplanationError("AI_NETWORK_FAILURE");
    });
  }
  return new Promise((resolve, reject) => {
    const cleanup = (): void => signal.removeEventListener("abort", onAbort);
    const onAbort = (): void => {
      cleanup();
      reject(new AiExplanationError("AI_REQUEST_ABORTED"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    void pendingSleep.then(
      () => {
        cleanup();
        resolve();
      },
      () => {
        cleanup();
        reject(new AiExplanationError("AI_NETWORK_FAILURE"));
      },
    );
    if (signal.aborted) onAbort();
  });
}

function extractCompletion(
  value: unknown,
  configuredModel: string,
  structuredOutputRequested: boolean,
): AiInferenceResult {
  if (!isRecord(value) || !Array.isArray(value.choices)) {
    throw new AiExplanationError("AI_INVALID_PROVIDER_RESPONSE");
  }
  const firstChoice = value.choices[0];
  if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) {
    throw new AiExplanationError("AI_INVALID_PROVIDER_RESPONSE");
  }
  const resolvedModel =
    typeof value.model === "string" && value.model.trim() ? value.model.trim() : configuredModel;
  const finishReason = typeof firstChoice.finish_reason === "string" ? firstChoice.finish_reason : "unknown";

  if (firstChoice.finish_reason === "error") {
    logWarn("ai.openrouter.completion_error", { configuredModel, resolvedModel, finishReason });
    throw new AiExplanationError("AI_MODEL_UNAVAILABLE");
  }
  if (firstChoice.finish_reason === "length") {
    logWarn("ai.openrouter.completion_truncated", {
      configuredModel,
      resolvedModel,
      finishReason,
      contentLength: typeof firstChoice.message.content === "string" ? firstChoice.message.content.length : 0,
    });
    throw new AiExplanationError("AI_INVALID_MODEL_OUTPUT");
  }
  if (firstChoice.finish_reason === "content_filter" || firstChoice.message.refusal) {
    logWarn("ai.openrouter.completion_filtered", { configuredModel, resolvedModel, finishReason });
    throw new AiExplanationError("AI_CONTENT_FILTERED");
  }
  if (typeof firstChoice.message.content !== "string") {
    throw new AiExplanationError("AI_INVALID_PROVIDER_RESPONSE");
  }
  if (!firstChoice.message.content.trim()) {
    logWarn("ai.openrouter.completion_empty", { configuredModel, resolvedModel, finishReason });
    throw new AiExplanationError("AI_EMPTY_RESPONSE");
  }
  logInfo("ai.openrouter.completion_received", {
    configuredModel,
    resolvedModel,
    finishReason,
    structuredOutput: structuredOutputRequested,
    contentLength: firstChoice.message.content.length,
  });
  return {
    content: firstChoice.message.content,
    provider: "OPENROUTER",
    model: resolvedModel,
    structuredOutput: structuredOutputRequested,
  };
}

export function createOpenRouterAiProvider(
  options: OpenRouterAiProviderOptions,
): AiExplanationProvider {
  const endpoint = validatedEndpoint(options.baseUrl);
  const apiKey = options.apiKey;
  const model = options.model.trim();
  if (
    apiKey.length < 8 ||
    apiKey.length > 512 ||
    apiKey.trim() !== apiKey ||
    /\s/.test(apiKey) ||
    !isValidModelId(model) ||
    !Number.isInteger(options.timeoutMs) ||
    options.timeoutMs < 1_000 ||
    options.timeoutMs > 60_000
  ) {
    throw new AiExplanationError("AI_CONFIGURATION_INVALID");
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const sleep = options.sleep ?? defaultSleep;

  async function sendAttempt(
    request: AiInferenceRequest,
    attempt: number,
    timeoutMs: number,
    responseFormat: AiResponseFormat | undefined,
  ): Promise<AttemptResult> {
    if (
      !Number.isInteger(request.maxOutputTokens) ||
      request.maxOutputTokens < 128 ||
      request.maxOutputTokens > 4_096
    ) {
      throw new AiExplanationError("AI_CONFIGURATION_INVALID");
    }
    const abortController = new AbortController();
    const onAbort = (): void => abortController.abort();
    const timer = setTimeout(() => abortController.abort(), timeoutMs);
    request.signal?.addEventListener("abort", onAbort, { once: true });
    if (request.signal?.aborted) abortController.abort();
    const serializedFormat = serializeResponseFormat(responseFormat);
    try {
      logInfo("ai.openrouter.request_start", {
        model,
        attempt,
        maxOutputTokens: request.maxOutputTokens,
        responseFormat: responseFormat?.type ?? "none",
      });
      const response = await fetchImpl(endpoint, {
        method: "POST",
        redirect: "error",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          accept: "application/json",
          "x-title": "API Contract Sentinel",
        },
        body: JSON.stringify({
          model,
          messages: request.messages,
          max_tokens: request.maxOutputTokens,
          ...(serializedFormat ? { response_format: serializedFormat, temperature: 0 } : {}),
        }),
        signal: abortController.signal,
      });
      if (!response.ok) {
        const body = await readBoundedBody(response, MAX_PROVIDER_ERROR_BYTES);
        const info = body.exceeded ? {} : decodeErrorInfo(body.text);
        if (responseFormat && isUnsupportedResponseFormatError(response.status, info)) {
          const fallbackResponseFormat =
            responseFormat.type === "json_schema" ? ({ type: "json_object" } as const) : null;
          logWarn("ai.openrouter.response_format_fallback", {
            model,
            status: response.status,
            from: responseFormat.type,
            to: fallbackResponseFormat ? fallbackResponseFormat.type : "none",
          });
          return { fallbackResponseFormat };
        }
        const freeModelUnavailable = response.status === 404 || isFreeModelUnavailable(info);
        const retryable =
          !freeModelUnavailable &&
          !isQuotaFailure(info) &&
          (response.status === 429 || [500, 502, 503, 504].includes(response.status));
        if (retryable) {
          const delay = retryDelay(response, attempt);
          if (delay !== undefined) {
            logWarn("ai.openrouter.retry_scheduled", {
              model,
              status: response.status,
              attempt,
              delayMs: delay,
            });
            return { retryAfterMs: delay };
          }
        }
        const mappedError = providerFailure(response.status, info);
        logWarn("ai.openrouter.http_error", {
          model,
          status: response.status,
          errorCode: mappedError.code,
          providerCode: info.code,
        });
        throw mappedError;
      }

      const body = await readBoundedBody(response, MAX_SUCCESS_RESPONSE_BYTES);
      if (body.exceeded) throw new AiExplanationError("AI_OUTPUT_TOO_LARGE");
      let decoded: unknown;
      try {
        decoded = JSON.parse(body.text);
      } catch {
        throw new AiExplanationError("AI_INVALID_PROVIDER_RESPONSE");
      }
      return {
        result: extractCompletion(decoded, model, Boolean(serializedFormat)),
      };
    } catch (error) {
      if (error instanceof AiExplanationError) throw error;
      if (request.signal?.aborted) throw new AiExplanationError("AI_REQUEST_ABORTED");
      if (abortController.signal.aborted) throw new AiExplanationError("AI_REQUEST_TIMEOUT");
      throw new AiExplanationError("AI_NETWORK_FAILURE");
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener("abort", onAbort);
    }
  }

  return {
    provider: "OPENROUTER",
    model,
    async generate(request) {
      if (request.signal?.aborted) throw new AiExplanationError("AI_REQUEST_ABORTED");
      const deadline = Date.now() + options.timeoutMs;
      let attempt = 0;
      let activeResponseFormat: AiResponseFormat | undefined = request.responseFormat;
      let usedFormatFallback = false;
      while (true) {
        if (request.signal?.aborted) throw new AiExplanationError("AI_REQUEST_ABORTED");
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) throw new AiExplanationError("AI_REQUEST_TIMEOUT");
        const result = await sendAttempt(request, attempt, remainingMs, activeResponseFormat);
        if (result.result) return result.result;
        if (result.fallbackResponseFormat !== undefined && !usedFormatFallback) {
          usedFormatFallback = true;
          activeResponseFormat = result.fallbackResponseFormat ?? undefined;
          continue;
        }
        if (result.retryAfterMs === undefined) {
          throw new AiExplanationError("AI_INVALID_PROVIDER_RESPONSE");
        }
        const remainingAfterRequest = deadline - Date.now();
        if (remainingAfterRequest <= 0) {
          throw new AiExplanationError("AI_REQUEST_TIMEOUT");
        }
        await waitForRetry(
          Math.min(result.retryAfterMs, remainingAfterRequest),
          request.signal,
          sleep,
        );
        attempt++;
      }
    },
  };
}
