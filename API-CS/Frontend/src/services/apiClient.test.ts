import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError, apiRequest } from "./apiClient";

describe("apiRequest cancellation and timeout handling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("uses the 45-second default timeout and throws REQUEST_TIMEOUT (408)", async () => {
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const requestPromise = apiRequest("/api/analyses");
    const assertion = expect(requestPromise).rejects.toMatchObject({
      name: "ApiClientError",
      statusCode: 408,
      code: "REQUEST_TIMEOUT",
    });

    await vi.advanceTimersByTimeAsync(44_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await assertion;
  });

  it("supports custom timeoutMs and cleans up listener on timeout", async () => {
    const externalController = new AbortController();
    const removeListenerSpy = vi.spyOn(
      externalController.signal,
      "removeEventListener",
    );

    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("The operation was aborted.", "AbortError"));
          });
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const requestPromise = apiRequest("/api/health", {
      timeoutMs: 1_500,
      signal: externalController.signal,
    });
    const assertion = expect(requestPromise).rejects.toMatchObject({
      name: "ApiClientError",
      statusCode: 408,
      code: "REQUEST_TIMEOUT",
    });

    await vi.advanceTimersByTimeAsync(1_500);
    await assertion;
    expect(removeListenerSpy).toHaveBeenCalledWith(
      "abort",
      expect.any(Function),
    );
  });

  it("propagates DOMException AbortError when external signal aborts in-flight and cleans up timer/listener", async () => {
    const externalController = new AbortController();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const removeListenerSpy = vi.spyOn(
      externalController.signal,
      "removeEventListener",
    );

    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const requestPromise = apiRequest("/api/analyses", {
      signal: externalController.signal,
    });

    externalController.abort();

    try {
      await requestPromise;
      expect.unreachable("Expected apiRequest to reject on external abort");
    } catch (error) {
      expect(error).toBeInstanceOf(DOMException);
      expect((error as DOMException).name).toBe("AbortError");
      expect(error).not.toBeInstanceOf(ApiClientError);
    }

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(removeListenerSpy).toHaveBeenCalledWith(
      "abort",
      expect.any(Function),
    );
  });

  it("rejects immediately with DOMException AbortError for an already-aborted external signal without calling fetch", async () => {
    const externalController = new AbortController();
    externalController.abort();

    const addListenerSpy = vi.spyOn(
      externalController.signal,
      "addEventListener",
    );
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    try {
      await apiRequest("/api/health", { signal: externalController.signal });
      expect.unreachable("Expected apiRequest to reject for pre-aborted signal");
    } catch (error) {
      expect(error).toBeInstanceOf(DOMException);
      expect((error as DOMException).name).toBe("AbortError");
    }

    expect(fetchMock).not.toHaveBeenCalled();
    expect(addListenerSpy).not.toHaveBeenCalled();
    expect(setTimeoutSpy).not.toHaveBeenCalled();
  });

  it("cleans up timer and external listener on successful response", async () => {
    const externalController = new AbortController();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const removeListenerSpy = vi.spyOn(
      externalController.signal,
      "removeEventListener",
    );

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await apiRequest<{ ok: boolean }>("/api/health", {
      signal: externalController.signal,
    });

    expect(result).toEqual({ ok: true });
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(removeListenerSpy).toHaveBeenCalledWith(
      "abort",
      expect.any(Function),
    );
  });

  it("maps non-abort fetch failures to NETWORK_ERROR and cleans up", async () => {
    const externalController = new AbortController();
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const removeListenerSpy = vi.spyOn(
      externalController.signal,
      "removeEventListener",
    );

    const fetchMock = vi
      .fn()
      .mockRejectedValue(new TypeError("Failed to fetch"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      apiRequest("/api/health", { signal: externalController.signal }),
    ).rejects.toMatchObject({
      name: "ApiClientError",
      statusCode: 0,
      code: "NETWORK_ERROR",
    });

    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);
    expect(removeListenerSpy).toHaveBeenCalledWith(
      "abort",
      expect.any(Function),
    );
  });
});
