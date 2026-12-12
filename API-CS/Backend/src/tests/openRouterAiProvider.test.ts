import { describe, expect, it, vi } from "vitest";
import { AiExplanationError } from "../services/ai-explanations/aiErrors";
import type { AiInferenceRequest } from "../services/ai-explanations/aiProvider";
import {
  createOpenRouterAiProvider,
} from "../services/ai-explanations/openRouterAiProvider";
import { createConfiguredAiProvider } from "../services/ai-explanations/providerFactory";

function completion(content: string, finishReason = "stop"): Response {
  return new Response(JSON.stringify({
    choices: [{
      finish_reason: finishReason,
      message: { content },
    }],
  }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function providerOptions(fetchImpl: typeof fetch, additions: Record<string, unknown> = {}) {
  return {
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "test-openrouter-key",
    model: "openrouter/free",
    timeoutMs: 1_000,
    fetchImpl,
    ...additions,
  };
}

function inferenceRequest(signal?: AbortSignal): AiInferenceRequest {
  return {
    messages: [
      { role: "system", content: "Return JSON only." },
      { role: "user", content: "{\"evidence\":[]}" },
    ],
    maxOutputTokens: 512,
    ...(signal ? { signal } : {}),
  };
}

describe("OpenRouter AI provider", () => {
  it("uses the OpenRouter Chat Completions endpoint, free router, and server-side bearer key", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(completion("{}"));
    const provider = createOpenRouterAiProvider(providerOptions(fetchMock));
    const result = await provider.generate(inferenceRequest());

    expect(result).toEqual({
      content: "{}",
      provider: "OPENROUTER",
      model: "openrouter/free",
      structuredOutput: false,
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init?.method).toBe("POST");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-openrouter-key");
    expect(new Headers(init?.headers).get("x-title")).toBe("API Contract Sentinel");
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      max_tokens: number;
      messages: unknown[];
    };
    expect(body).toMatchObject({
      model: "openrouter/free",
      max_tokens: 512,
      messages: inferenceRequest().messages,
    });
    expect(JSON.stringify(body)).not.toContain("test-openrouter-key");
  });

  it("rejects missing secrets, invalid model IDs, and endpoints outside the official API origin", () => {
    const fetchMock = vi.fn<typeof fetch>();
    for (const invalid of [
      { apiKey: "" },
      { apiKey: "test key with spaces" },
      { model: "" },
      { model: "invalid-model-without-slash" },
      { model: "openai/gpt 4o" },
      { baseUrl: "https://attacker.example/api/v1" },
      { baseUrl: "http://openrouter.ai/api/v1" },
      { baseUrl: "https://openrouter.ai/api/v1?key=secret" },
      { baseUrl: "https://user:pass@openrouter.ai/api/v1" },
    ]) {
      expect(() => createOpenRouterAiProvider(providerOptions(fetchMock, invalid)))
        .toThrowError(AiExplanationError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("supports multiple valid OpenRouter models and sends structured response_format with safe fallback", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        error: { message: "json_schema response_format is not supported by this model" },
      }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        model: "openai/gpt-4o-mini",
        choices: [{ finish_reason: "stop", message: { content: "{}" } }],
      }), { status: 200 }));

    const provider = createOpenRouterAiProvider(providerOptions(fetchMock, {
      model: "openai/gpt-4o-mini",
    }));
    const result = await provider.generate({
      ...inferenceRequest(),
      responseFormat: {
        type: "json_schema",
        jsonSchema: {
          name: "api_contract_explanation",
          strict: true,
          schema: { type: "object" },
        },
      },
    });

    expect(result).toEqual({
      content: "{}",
      provider: "OPENROUTER",
      model: "openai/gpt-4o-mini",
      structuredOutput: true,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    const secondBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(firstBody.response_format).toMatchObject({ type: "json_schema" });
    expect(secondBody.response_format).toEqual({ type: "json_object" });
  });

  it("keeps the integration disabled unless explicitly enabled and rejects bad configuration", () => {
    expect(createConfiguredAiProvider({ environment: {} })).toBeUndefined();
    expect(createConfiguredAiProvider({
      environment: { AI_ENABLED: "false", AI_PROVIDER: "openrouter" },
    })).toBeUndefined();

    expect(() => createConfiguredAiProvider({
      environment: {
        AI_ENABLED: "true",
        AI_PROVIDER: "openrouter",
        OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
        OPENROUTER_MODEL: "openrouter/free",
      },
    })).toThrowError(AiExplanationError);
    expect(() => createConfiguredAiProvider({
      environment: {
        AI_ENABLED: "true",
        AI_PROVIDER: "unsupported",
      },
    })).toThrowError(AiExplanationError);
    expect(() => createConfiguredAiProvider({
      environment: {
        AI_ENABLED: "yes",
        AI_PROVIDER: "openrouter",
      },
    })).toThrowError(AiExplanationError);
  });

  it("passes the configured free router and timeout through the factory", () => {
    const factory = vi.fn(() => ({
      provider: "OPENROUTER",
      model: "openrouter/free",
      async generate() {
        return {
          content: "{}",
          provider: "OPENROUTER",
          model: "openrouter/free",
          structuredOutput: false,
        };
      },
    }));
    createConfiguredAiProvider({
      environment: {
        AI_ENABLED: "true",
        AI_PROVIDER: "openrouter",
        OPENROUTER_API_KEY: "test-openrouter-key",
        OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
        OPENROUTER_MODEL: "openrouter/free",
        OPENROUTER_TIMEOUT_MS: "12000",
      },
      openRouterProviderFactory: factory,
    });
    expect(factory).toHaveBeenCalledWith(expect.objectContaining({
      model: "openrouter/free",
      timeoutMs: 12_000,
    }));
    expect(() => createConfiguredAiProvider({
      environment: {
        AI_ENABLED: "true",
        AI_PROVIDER: "openrouter",
        OPENROUTER_API_KEY: "test-openrouter-key",
        OPENROUTER_BASE_URL: "https://openrouter.ai/api/v1",
        OPENROUTER_MODEL: "openrouter/free",
        OPENROUTER_TIMEOUT_MS: "not-a-number",
      },
    })).toThrowError(AiExplanationError);
  });

  it.each([
    [401, "AI_AUTHENTICATION_FAILED", 1],
    [403, "AI_AUTHORIZATION_FAILED", 1],
    [402, "AI_QUOTA_EXCEEDED", 1],
    [429, "AI_RATE_LIMITED", 2],
    [500, "AI_PROVIDER_UNAVAILABLE", 2],
  ] as const)("maps HTTP %s to a safe error with bounded retries", async (status, code, calls) => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({
        error: { code: "provider_error", message: "private token and internal provider detail" },
      }), { status }),
    );
    const provider = createOpenRouterAiProvider(providerOptions(fetchMock, {
      sleep: async () => {},
    }));
    await expect(provider.generate(inferenceRequest())).rejects.toMatchObject({
      code,
      message: expect.not.stringContaining("private token"),
    });
    expect(fetchMock).toHaveBeenCalledTimes(calls);
  });

  it("returns a retryable free-model-unavailable error without futile retries", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({
        error: { message: "No endpoints found for the requested free model" },
      }), { status: 404 }),
    );
    const provider = createOpenRouterAiProvider(providerOptions(fetchMock));
    await expect(provider.generate(inferenceRequest())).rejects.toMatchObject({
      code: "AI_MODEL_UNAVAILABLE",
      statusCode: 503,
      message: expect.stringContaining("retry later"),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("honors bounded Retry-After and does not retry quota failures", async () => {
    const sleep = vi.fn<(milliseconds: number) => Promise<void>>(async () => {});
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("rate limited", {
        status: 429,
        headers: { "retry-after": "1" },
      }))
      .mockResolvedValueOnce(completion("{}"));
    const provider = createOpenRouterAiProvider(providerOptions(fetchMock, { sleep }));
    await expect(provider.generate(inferenceRequest())).resolves.toMatchObject({ content: "{}" });
    expect(sleep.mock.calls[0]?.[0]).toBeGreaterThan(0);
    expect(sleep.mock.calls[0]?.[0]).toBeLessThanOrEqual(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aborts retry backoff promptly when the client cancels", async () => {
    let finishSleep: (() => void) | undefined;
    const sleep = vi.fn(() => new Promise<void>((resolve) => {
      finishSleep = resolve;
    }));
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("rate limited", { status: 429 }),
    );
    const provider = createOpenRouterAiProvider(providerOptions(fetchMock, { sleep }));
    const controller = new AbortController();
    const pending = provider.generate(inferenceRequest(controller.signal));
    await vi.waitFor(() => expect(sleep).toHaveBeenCalledOnce());
    controller.abort();

    await expect(pending).rejects.toMatchObject({ code: "AI_REQUEST_ABORTED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finishSleep?.();
  });

  it("handles network failures and bounds a single request timeout", async () => {
    const network = createOpenRouterAiProvider(providerOptions(
      vi.fn<typeof fetch>().mockRejectedValue(new Error("secret-bearing internal error")),
    ));
    await expect(network.generate(inferenceRequest())).rejects.toMatchObject({
      code: "AI_NETWORK_FAILURE",
      message: expect.not.stringContaining("secret-bearing"),
    });

    vi.useFakeTimers();
    try {
      const fetchMock = vi.fn<typeof fetch>().mockImplementation((_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")), { once: true });
        }),
      );
      const provider = createOpenRouterAiProvider(providerOptions(fetchMock));
      const pending = provider.generate(inferenceRequest());
      const rejected = expect(pending).rejects.toMatchObject({ code: "AI_REQUEST_TIMEOUT" });
      await vi.advanceTimersByTimeAsync(1_000);
      await rejected;
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the timeout active while streaming and rejects a body over the byte limit", async () => {
    vi.useFakeTimers();
    try {
      const streamFetch = vi.fn<typeof fetch>().mockImplementation((_input, init) =>
        Promise.resolve(new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener("abort", () => controller.error(new Error("aborted")), {
              once: true,
            });
          },
        }))),
      );
      const provider = createOpenRouterAiProvider(providerOptions(streamFetch));
      const pending = provider.generate(inferenceRequest());
      const rejected = expect(pending).rejects.toMatchObject({ code: "AI_REQUEST_TIMEOUT" });
      await vi.advanceTimersByTimeAsync(1_000);
      await rejected;
    } finally {
      vi.useRealTimers();
    }

    const tooLarge = new Response("x".repeat(256 * 1024 + 1), {
      headers: { "content-length": String(256 * 1024 + 1) },
    });
    const oversizedProvider = createOpenRouterAiProvider(providerOptions(
      vi.fn<typeof fetch>().mockResolvedValue(tooLarge),
    ));
    await expect(oversizedProvider.generate(inferenceRequest())).rejects.toMatchObject({
      code: "AI_OUTPUT_TOO_LARGE",
    });

    let streamCancelled = false;
    const streamedOversize = new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(256 * 1024));
        controller.enqueue(new Uint8Array(1));
      },
      cancel() {
        streamCancelled = true;
      },
    }));
    const streamingProvider = createOpenRouterAiProvider(providerOptions(
      vi.fn<typeof fetch>().mockResolvedValue(streamedOversize),
    ));
    await expect(streamingProvider.generate(inferenceRequest())).rejects.toMatchObject({
      code: "AI_OUTPUT_TOO_LARGE",
    });
    expect(streamCancelled).toBe(true);
  });

  it.each([
    [new Response("{", { status: 200 }), "AI_INVALID_PROVIDER_RESPONSE"],
    [completion(" "), "AI_EMPTY_RESPONSE"],
    [completion("partial", "length"), "AI_INVALID_MODEL_OUTPUT"],
    [new Response(JSON.stringify({ choices: [] }), { status: 200 }), "AI_INVALID_PROVIDER_RESPONSE"],
    [completion("", "error"), "AI_MODEL_UNAVAILABLE"],
  ] as const)("rejects malformed, empty, truncated, or unavailable responses", async (response, code) => {
    const provider = createOpenRouterAiProvider(providerOptions(
      vi.fn<typeof fetch>().mockResolvedValue(response),
    ));
    await expect(provider.generate(inferenceRequest())).rejects.toMatchObject({ code });
  });

  it("does not make a request after caller cancellation", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(completion("{}"));
    const provider = createOpenRouterAiProvider(providerOptions(fetchMock));
    const controller = new AbortController();
    controller.abort();
    await expect(provider.generate(inferenceRequest(controller.signal))).rejects.toMatchObject({
      code: "AI_REQUEST_ABORTED",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
