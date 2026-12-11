import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import type { ClientRequest } from "node:http";
import type {
  LiveTransportRequest,
  LiveTransportResponse,
} from "./types";
import { LiveValidationError } from "./types";

const tlsErrorCodes = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "ERR_TLS_CERT_SIGNATURE_ALGORITHM_UNSUPPORTED",
  "ERR_TLS_HANDSHAKE_TIMEOUT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);

function errorCode(error: unknown): string | undefined {
  if (error === null || typeof error !== "object" || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

function isTlsError(error: unknown): boolean {
  const code = errorCode(error) ?? "";
  const message = error instanceof Error ? error.message : "";
  return (
    tlsErrorCodes.has(code) ||
    code.startsWith("ERR_TLS_") ||
    code.startsWith("ERR_SSL_") ||
    code.includes("CERT") ||
    /tls|ssl|wrong version|alert protocol|handshake/i.test(message)
  );
}

function transportError(error: unknown, timedOut: boolean): LiveValidationError {
  if (timedOut || errorCode(error) === "ETIMEDOUT") {
    return new LiveValidationError(
      "REQUEST_TIMEOUT",
      "The live API request exceeded its configured timeout.",
      504,
    );
  }
  if (isTlsError(error)) {
    return new LiveValidationError(
      "TLS_FAILURE",
      "The target TLS connection could not be verified.",
      502,
    );
  }
  const code = errorCode(error) ?? "";
  if (code.startsWith("HPE_")) {
    return new LiveValidationError(
      "INVALID_RESPONSE",
      "The target returned a malformed HTTP response.",
      502,
    );
  }
  return new LiveValidationError(
    "CONNECTION_FAILED",
    "The live API request could not be completed.",
    502,
  );
}

export function executeHttpRequest(
  request: LiveTransportRequest,
): Promise<LiveTransportResponse> {
  const pinnedAddress = request.target.addresses[0];
  if (!pinnedAddress) {
    return Promise.reject(
      new LiveValidationError(
        "TARGET_REJECTED",
        "The target has no validated network address.",
        403,
      ),
    );
  }

  const url = request.target.url;
  const hostname = url.hostname.startsWith("[")
    ? url.hostname.slice(1, -1)
    : url.hostname;
  const isDnsHostname = isIP(hostname) === 0;
  const agent = url.protocol === "https:"
    ? new https.Agent({ keepAlive: false })
    : new http.Agent({ keepAlive: false });
  const client = url.protocol === "https:" ? https : http;
  const headers = {
    ...request.headers,
    host: url.host,
    "accept-encoding": "identity",
  };

  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let bodySize = 0;
    let timeout: NodeJS.Timeout | undefined;
    let outgoing: ClientRequest | undefined;
    const chunks: Buffer[] = [];
    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      request.signal?.removeEventListener("abort", onAbort);
      agent.destroy();
      action();
    };
    const fail = (error: LiveValidationError): void => {
      finish(() => reject(error));
    };
    const onAbort = (): void => {
      fail(
        new LiveValidationError(
          "REQUEST_ABORTED",
          "The live API request was aborted.",
          499,
        ),
      );
      outgoing?.destroy();
    };

    try {
      outgoing = client.request(
        {
          protocol: url.protocol,
          hostname: pinnedAddress.address,
          family: pinnedAddress.family,
          port: url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
          method: request.method.toUpperCase(),
          path: request.pathAndQuery,
          headers,
          agent,
          ...(isDnsHostname ? { servername: hostname } : {}),
        },
        (incoming) => {
          const rawLength = incoming.headers["content-length"];
          const declaredLength = typeof rawLength === "string" ? Number(rawLength) : Number.NaN;
          const statusCode = incoming.statusCode;
          const bodyForbidden =
            request.method === "head" ||
            statusCode === 204 ||
            statusCode === 304 ||
            (statusCode !== undefined && statusCode >= 100 && statusCode < 200);
          if (
            !bodyForbidden &&
            Number.isFinite(declaredLength) &&
            declaredLength > request.maxResponseBytes
          ) {
            fail(
              new LiveValidationError(
                "RESPONSE_TOO_LARGE",
                "The target response exceeded the configured size limit.",
                502,
              ),
            );
            incoming.destroy();
            outgoing?.destroy();
            return;
          }
          incoming.on("data", (chunk: Buffer | string) => {
            if (settled) return;
            const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            bodySize += buffer.byteLength;
            if (bodySize > request.maxResponseBytes) {
              fail(
                new LiveValidationError(
                  "RESPONSE_TOO_LARGE",
                  "The target response exceeded the configured size limit.",
                  502,
                ),
              );
              incoming.destroy();
              outgoing?.destroy();
              return;
            }
            chunks.push(buffer);
          });
          incoming.on("aborted", () => {
            fail(
              new LiveValidationError(
                "INVALID_RESPONSE",
                "The target closed the response before it was complete.",
                502,
              ),
            );
          });
          incoming.on("error", () => {
            fail(
              new LiveValidationError(
                "INVALID_RESPONSE",
                "The target response could not be read.",
                502,
              ),
            );
          });
          incoming.on("end", () => {
            const statusCode = incoming.statusCode;
            if (statusCode === undefined) {
              fail(
                new LiveValidationError(
                  "INVALID_RESPONSE",
                  "The target returned an invalid HTTP status.",
                  502,
                ),
              );
              return;
            }
            const responseHeaders: Record<string, string | readonly string[] | undefined> = {};
            for (const [name, value] of Object.entries(incoming.headers)) {
              responseHeaders[name] = value;
            }
            finish(() =>
              resolve({
                statusCode,
                headers: responseHeaders,
                body: Buffer.concat(chunks, bodySize),
              }),
            );
          });
        },
      );
    } catch (error) {
      agent.destroy();
      reject(transportError(error, false));
      return;
    }

    timeout = setTimeout(() => {
      timedOut = true;
      outgoing?.destroy();
      fail(transportError(undefined, true));
    }, request.timeoutMs);
    timeout.unref();
    outgoing.on("error", (error: unknown) => fail(transportError(error, timedOut)));
    if (request.signal?.aborted) {
      onAbort();
      return;
    }
    request.signal?.addEventListener("abort", onAbort, { once: true });

    if (request.body) outgoing.write(request.body);
    outgoing.end();
  });
}
