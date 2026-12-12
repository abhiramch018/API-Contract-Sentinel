import type { ApiErrorDetail, ApiErrorPayload } from "@/types/analysis";

export const API_BASE_URL: string =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, "") ||
  "http://localhost:5000";

export class ApiClientError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];

  constructor(
    message: string,
    statusCode: number,
    code = "REQUEST_FAILED",
    details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = "ApiClientError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
}

function createAbortError(cause?: unknown): DOMException {
  if (cause instanceof DOMException && cause.name === "AbortError") {
    return cause;
  }
  return new DOMException("The operation was aborted.", "AbortError");
}

export async function apiRequest<TResponse>(
  path: string,
  init: ApiRequestOptions = {},
): Promise<TResponse> {
  const { timeoutMs = 45_000, signal: externalSignal, ...fetchInit } = init;
  const url = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

  if (externalSignal?.aborted) {
    throw createAbortError(externalSignal.reason);
  }

  const headers = new Headers(fetchInit.headers);
  if (!(fetchInit.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort();
  };

  if (externalSignal) {
    externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...fetchInit,
      headers,
      signal: controller.signal,
    });
  } catch (networkError) {
    if (externallyAborted || externalSignal?.aborted) {
      throw createAbortError(networkError);
    }
    if (timedOut) {
      throw new ApiClientError(
        `Request timed out after ${Math.round(timeoutMs / 1000)}s.`,
        408,
        "REQUEST_TIMEOUT",
      );
    }
    throw new ApiClientError(
      networkError instanceof Error
        ? `Unable to reach API server (${networkError.message}).`
        : "Unable to reach API server.",
      0,
      "NETWORK_ERROR",
    );
  } finally {
    globalThis.clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }

  const contentType = response.headers.get("content-type") ?? "";
  const isJson = contentType.includes("application/json");

  if (!response.ok) {
    if (isJson) {
      try {
        const payload = (await response.json()) as Partial<ApiErrorPayload>;
        if (payload.error) {
          throw new ApiClientError(
            payload.error.message || `Request failed with status ${response.status}`,
            response.status,
            payload.error.code || "API_ERROR",
            payload.error.details ?? [],
          );
        }
      } catch (err) {
        if (err instanceof ApiClientError) throw err;
      }
    }
    throw new ApiClientError(
      `Request failed with status ${response.status} (${response.statusText})`,
      response.status,
      "HTTP_ERROR",
    );
  }

  if (isJson) {
    return (await response.json()) as TResponse;
  }

  return (await response.text()) as unknown as TResponse;
}
