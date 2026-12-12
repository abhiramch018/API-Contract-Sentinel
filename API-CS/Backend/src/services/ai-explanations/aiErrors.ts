export type AiExplanationErrorCode =
  | "AI_INPUT_INVALID"
  | "AI_INPUT_TOO_LARGE"
  | "AI_PROVIDER_DISABLED"
  | "AI_CONFIGURATION_INVALID"
  | "AI_AUTHENTICATION_FAILED"
  | "AI_AUTHORIZATION_FAILED"
  | "AI_RATE_LIMITED"
  | "AI_QUOTA_EXCEEDED"
  | "AI_MODEL_UNAVAILABLE"
  | "AI_PROVIDER_UNAVAILABLE"
  | "AI_REQUEST_TIMEOUT"
  | "AI_REQUEST_ABORTED"
  | "AI_NETWORK_FAILURE"
  | "AI_INVALID_PROVIDER_RESPONSE"
  | "AI_EMPTY_RESPONSE"
  | "AI_OUTPUT_TOO_LARGE"
  | "AI_CONTENT_FILTERED"
  | "AI_INVALID_MODEL_OUTPUT";

export interface AiErrorDiagnostic {
  code: string;
  message: string;
}

const httpStatusByCode: Record<AiExplanationErrorCode, number> = {
  AI_INPUT_INVALID: 400,
  AI_INPUT_TOO_LARGE: 413,
  AI_PROVIDER_DISABLED: 503,
  AI_CONFIGURATION_INVALID: 503,
  AI_AUTHENTICATION_FAILED: 502,
  AI_AUTHORIZATION_FAILED: 502,
  AI_RATE_LIMITED: 503,
  AI_QUOTA_EXCEEDED: 503,
  AI_MODEL_UNAVAILABLE: 503,
  AI_PROVIDER_UNAVAILABLE: 502,
  AI_REQUEST_TIMEOUT: 504,
  AI_REQUEST_ABORTED: 499,
  AI_NETWORK_FAILURE: 502,
  AI_INVALID_PROVIDER_RESPONSE: 502,
  AI_EMPTY_RESPONSE: 502,
  AI_OUTPUT_TOO_LARGE: 502,
  AI_CONTENT_FILTERED: 422,
  AI_INVALID_MODEL_OUTPUT: 502,
};

const safeMessages: Record<AiExplanationErrorCode, string> = {
  AI_INPUT_INVALID: "The deterministic analysis input is invalid.",
  AI_INPUT_TOO_LARGE: "The deterministic analysis input exceeds the configured limit.",
  AI_PROVIDER_DISABLED: "AI explanations are disabled because no provider is configured.",
  AI_CONFIGURATION_INVALID: "The AI provider configuration is invalid.",
  AI_AUTHENTICATION_FAILED: "The AI provider rejected its configured credentials.",
  AI_AUTHORIZATION_FAILED: "The configured AI deployment is not authorized.",
  AI_RATE_LIMITED: "The AI provider rate limit was exceeded.",
  AI_QUOTA_EXCEEDED: "The AI provider quota is exhausted.",
  AI_MODEL_UNAVAILABLE: "The configured OpenRouter model is currently unavailable; retry later.",
  AI_PROVIDER_UNAVAILABLE: "The AI provider is temporarily unavailable.",
  AI_REQUEST_TIMEOUT: "The AI provider request exceeded its configured timeout.",
  AI_REQUEST_ABORTED: "The AI explanation request was aborted.",
  AI_NETWORK_FAILURE: "The AI provider request could not be completed.",
  AI_INVALID_PROVIDER_RESPONSE: "The AI provider returned an invalid response.",
  AI_EMPTY_RESPONSE: "The AI provider returned no explanation content.",
  AI_OUTPUT_TOO_LARGE: "The AI provider response exceeded the configured limit.",
  AI_CONTENT_FILTERED: "The AI provider filtered the explanation request.",
  AI_INVALID_MODEL_OUTPUT: "The AI provider output failed strict validation.",
};

export class AiExplanationError extends Error {
  public readonly statusCode: number;

  constructor(
    public readonly code: AiExplanationErrorCode,
    public readonly diagnostics: readonly AiErrorDiagnostic[] = [],
  ) {
    super(safeMessages[code]);
    this.name = "AiExplanationError";
    this.statusCode = httpStatusByCode[code];
  }
}
