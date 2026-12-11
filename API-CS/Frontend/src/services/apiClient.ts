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

export async function apiRequest<TResponse>(
  path: string,
  init: RequestInit = {},
): Promise<TResponse> {
  const url = `${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`;

  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
    });
  } catch (networkError) {
    throw new ApiClientError(
      networkError instanceof Error
        ? `Unable to reach API server (${networkError.message}).`
        : "Unable to reach API server.",
      0,
      "NETWORK_ERROR",
    );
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
