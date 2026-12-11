import { createServer } from "node:http";
import type { Server as HttpServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import type { Server as TcpServer } from "node:net";
import type { Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { executeHttpRequest } from "../services/live-validation/httpTransport";
import { approveTargetUrl } from "../services/live-validation/targetUrlPolicy";
import type { TargetAddress } from "../services/live-validation/targetUrlPolicy";
import type { ApprovedTarget, LiveTransportRequest } from "../services/live-validation/types";

const servers: Array<HttpServer | TcpServer> = [];
const sockets = new Set<Socket>();

afterEach(async () => {
  for (const socket of sockets) socket.destroy();
  sockets.clear();
  for (const server of servers.splice(0)) {
    if ("closeAllConnections" in server) server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function listen(server: HttpServer | TcpServer): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server did not bind a TCP port.");
  return address.port;
}

function policy(
  origin: string,
  addresses: readonly TargetAddress[],
  allowedPrivateAddresses: ReadonlySet<string> = new Set(),
) {
  return {
    allowedOrigins: new Set([new URL(origin).origin]),
    allowedPrivateAddresses,
    resolveHost: async () => addresses,
  };
}

async function approvedLocalTarget(port: number, protocol: "http:" | "https:" = "http:"): Promise<ApprovedTarget> {
  const targetUrl = `${protocol}//allowed.local:${port}`;
  return approveTargetUrl(
    targetUrl,
    policy(
      targetUrl,
      [{ address: "127.0.0.1", family: 4 }],
      new Set(["127.0.0.1"]),
    ),
  );
}

function transportRequest(
  target: ApprovedTarget,
  options: Partial<LiveTransportRequest> = {},
): LiveTransportRequest {
  return {
    target,
    method: "get",
    pathAndQuery: "/",
    headers: { host: target.url.host },
    timeoutMs: 1_000,
    maxResponseBytes: 1_024,
    ...options,
  };
}

describe("target URL security policy", () => {
  it.each([
    ["localhost", "http://localhost:8000"],
    ["IPv4 loopback", "http://127.0.0.1:8000"],
    ["IPv4 private", "http://10.2.3.4:8000"],
    ["IPv4 link-local", "http://169.254.169.254:8000"],
    ["cloud metadata hostname", "http://metadata.google.internal:8000"],
    ["IPv6 loopback", "http://[::1]:8000"],
    ["IPv6 unique local", "http://[fd12::1]:8000"],
    ["IPv6 link-local", "http://[fe80::1]:8000"],
    ["IPv4-mapped IPv6 loopback", "http://[::ffff:127.0.0.1]:8000"],
    ["IPv4-compatible alternate spelling", "http://2130706433:8000"],
  ])("rejects %s by default", async (_label, target) => {
    const origin = new URL(target).origin;
    await expect(
      approveTargetUrl(target, policy(origin, [{ address: "8.8.8.8", family: 4 }])),
    ).rejects.toMatchObject({ code: "TARGET_REJECTED" });
  });

  it("allows an exact private address only when both the origin and IP are explicitly allowlisted", async () => {
    const origin = "http://127.0.0.1:8080";
    await expect(
      approveTargetUrl(origin, policy(origin, [{ address: "127.0.0.1", family: 4 }])),
    ).rejects.toMatchObject({ code: "TARGET_REJECTED" });

    await expect(
      approveTargetUrl(
        origin,
        policy(origin, [{ address: "127.0.0.1", family: 4 }], new Set(["127.0.0.1"])),
      ),
    ).resolves.toMatchObject({ addresses: [{ address: "127.0.0.1", family: 4 }] });
  });

  it("allows localhost only when its resolved loopback address is explicitly allowlisted", async () => {
    const origin = "http://localhost:8000";
    await expect(
      approveTargetUrl(
        origin,
        policy(origin, [{ address: "127.0.0.1", family: 4 }], new Set(["127.0.0.1"])),
      ),
    ).resolves.toMatchObject({ addresses: [{ address: "127.0.0.1", family: 4 }] });
  });

  it("rejects mixed public/private DNS results and prohibited DNS answers", async () => {
    const origin = "https://mixed.example.test";
    await expect(
      approveTargetUrl(
        origin,
        policy(origin, [
          { address: "8.8.8.8", family: 4 },
          { address: "10.0.0.1", family: 4 },
        ], new Set(["10.0.0.1"])),
      ),
    ).rejects.toMatchObject({ code: "TARGET_REJECTED" });
    await expect(
      approveTargetUrl(origin, policy(origin, [{ address: "169.254.169.254", family: 4 }])),
    ).rejects.toMatchObject({ code: "TARGET_REJECTED" });
  });

  it("rejects malformed, unsupported-scheme, and credential-bearing URLs", async () => {
    const policyOptions = policy("https://safe.example.test", [{ address: "8.8.8.8", family: 4 }]);
    for (const target of [
      "not a URL",
      "ftp://safe.example.test",
      "https://user:password@safe.example.test",
      "https://safe.example.test/?unexpected=query",
    ]) {
      await expect(approveTargetUrl(target, policyOptions)).rejects.toMatchObject({
        code: "TARGET_REJECTED",
      });
    }
  });

  it("classifies DNS failures and pins the resolved address for transport", async () => {
    const origin = "https://api.example.test";
    await expect(
      approveTargetUrl(origin, {
        allowedOrigins: new Set([origin]),
        resolveHost: async () => { throw new Error("internal DNS detail"); },
      }),
    ).rejects.toMatchObject({ code: "DNS_RESOLUTION_FAILED" });

    let lookups = 0;
    const port = await listen(createServer((_request, response) => response.end("ok")));
    const targetUrl = `http://rebinding.example.test:${port}`;
    const approved = await approveTargetUrl(targetUrl, {
      ...policy(targetUrl, [{ address: "127.0.0.1", family: 4 }], new Set(["127.0.0.1"])),
      resolveHost: async () => {
        lookups++;
        return [{ address: "127.0.0.1", family: 4 }];
      },
    });
    const result = await executeHttpRequest(transportRequest(approved));

    expect(result.body.toString("utf8")).toBe("ok");
    expect(lookups).toBe(1);
  });

  it("bounds DNS resolution time", async () => {
    vi.useFakeTimers();
    try {
      const origin = "https://slow.example.test";
      const pending = approveTargetUrl(origin, {
        allowedOrigins: new Set([origin]),
        resolveHost: () => new Promise<readonly TargetAddress[]>(() => {}),
      });
      const expectedFailure = expect(pending).rejects.toMatchObject({ code: "DNS_TIMEOUT" });
      await vi.advanceTimersByTimeAsync(3_000);
      await expectedFailure;
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("pinned HTTP transport", () => {
  it("does not follow redirects", async () => {
    let hits = 0;
    const port = await listen(createServer((_request, response) => {
      hits++;
      response.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
      response.end();
    }));
    const target = await approvedLocalTarget(port);
    const result = await executeHttpRequest(transportRequest(target));
    expect(result.statusCode).toBe(302);
    expect(hits).toBe(1);
  });

  it("bounds response size from headers and streamed bytes", async () => {
    const port = await listen(createServer((_request, response) => {
      response.writeHead(200, { "content-length": "2048" });
      response.end("x".repeat(2048));
    }));
    const target = await approvedLocalTarget(port);
    await expect(
      executeHttpRequest(transportRequest(target, { maxResponseBytes: 1_024 })),
    ).rejects.toMatchObject({ code: "RESPONSE_TOO_LARGE" });
  });

  it("enforces the response limit while streaming chunked bodies", async () => {
    const port = await listen(createServer((_request, response) => {
      response.write("x".repeat(600));
      response.end("x".repeat(600));
    }));
    const target = await approvedLocalTarget(port);
    await expect(
      executeHttpRequest(transportRequest(target, { maxResponseBytes: 1_024 })),
    ).rejects.toMatchObject({ code: "RESPONSE_TOO_LARGE" });
  });

  it("enforces the request timeout and reports a sanitized error", async () => {
    const port = await listen(createServer((_request, response) => {
      response.writeHead(200);
    }));
    const target = await approvedLocalTarget(port);
    await expect(
      executeHttpRequest(transportRequest(target, { timeoutMs: 100 })),
    ).rejects.toMatchObject({
      code: "REQUEST_TIMEOUT",
      message: "The live API request exceeded its configured timeout.",
    });
  });

  it("maps TLS negotiation and malformed HTTP responses to sanitized errors", async () => {
    const httpPort = await listen(createServer((_request, response) => response.end("plain")));
    const httpsTarget = await approvedLocalTarget(httpPort, "https:");
    await expect(executeHttpRequest(transportRequest(httpsTarget))).rejects.toMatchObject({
      code: "TLS_FAILURE",
    });

    const tcpPort = await listen(createTcpServer((socket) => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
      socket.end("NOT HTTP\r\n\r\n");
    }));
    const malformedTarget = await approvedLocalTarget(tcpPort);
    await expect(executeHttpRequest(transportRequest(malformedTarget))).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  });

  it("aborts pending requests and maps connection failures", async () => {
    const port = await listen(createServer((_request, response) => {
      response.writeHead(200);
    }));
    const target = await approvedLocalTarget(port);
    const controller = new AbortController();
    const pending = executeHttpRequest(
      transportRequest(target, { signal: controller.signal }),
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: "REQUEST_ABORTED" });

    const unusedServer = createServer();
    const closedPort = await listen(unusedServer);
    const serverIndex = servers.indexOf(unusedServer);
    if (serverIndex !== -1) servers.splice(serverIndex, 1);
    await new Promise<void>((resolve, reject) => {
      unusedServer.close((error) => error ? reject(error) : resolve());
    });
    const refusedTargetUrl = `http://refused.example.test:${closedPort}`;
    const refusedTarget = await approveTargetUrl(
      refusedTargetUrl,
      policy(refusedTargetUrl, [{ address: "127.0.0.1", family: 4 }], new Set(["127.0.0.1"])),
    );
    await expect(
      executeHttpRequest(transportRequest(refusedTarget)),
    ).rejects.toMatchObject({ code: "CONNECTION_FAILED" });
  });
});
