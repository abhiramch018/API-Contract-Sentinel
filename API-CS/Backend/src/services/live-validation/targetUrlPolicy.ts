import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { ApprovedTarget } from "./types";
import { LiveValidationError } from "./types";

export interface TargetAddress {
  address: string;
  family: 4 | 6;
}

export interface TargetPolicyOptions {
  allowedOrigins: ReadonlySet<string>;
  allowedPrivateAddresses?: ReadonlySet<string>;
  resolveHost?: (hostname: string) => Promise<readonly TargetAddress[]>;
}

class DnsResolutionTimeout extends Error {}

const DNS_TIMEOUT_MS = 3_000;
const MAX_DNS_ADDRESSES = 64;

const ipv4HardBlockedRanges: ReadonlyArray<readonly [number, number]> = [
  [0x00000000, 8],
  [0xa9fe0000, 16],
  [0x646464c8, 32],
  [0xc0000000, 24],
  [0xc0000200, 24],
  [0xc0586300, 24],
  [0xc6120000, 15],
  [0xc6336400, 24],
  [0xcb007100, 24],
  [0xa83f8110, 32],
  [0xe0000000, 4],
  [0xf0000000, 4],
  [0xffffffff, 32],
];

const ipv4PrivateRanges: ReadonlyArray<readonly [number, number]> = [
  [0x0a000000, 8],
  [0x64400000, 10],
  [0x7f000000, 8],
  [0xac100000, 12],
  [0xc0a80000, 16],
];

const ipv6HardBlockedRanges: ReadonlyArray<readonly [bigint, number]> = [
  [0xfe800000000000000000000000000000n, 10],
  [0xff000000000000000000000000000000n, 8],
  [0x20010000000000000000000000000000n, 23],
  [0x20010db8000000000000000000000000n, 32],
  [0x20010002000000000000000000000000n, 48],
  [0x20020000000000000000000000000000n, 16],
  [0x3fff0000000000000000000000000000n, 20],
];

const ipv6PrivateRanges: ReadonlyArray<readonly [bigint, number]> = [
  [0xfc000000000000000000000000000000n, 7],
  [0x00000000000000000000000000000001n, 128],
];
const metadataIpv6Address = ipv6Number("fd00:ec2::254");
const metadataHostnames = new Set([
  "metadata",
  "metadata.google.internal",
  "metadata.azure.internal",
  "instance-data.ec2.internal",
]);

function isInIpv4Range(address: number, network: number, prefix: number): boolean {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (address & mask) === (network & mask);
}

function ipv4Number(address: string): number | undefined {
  if (isIP(address) !== 4) return undefined;
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return undefined;
  return parts.reduce((value, part) => ((value << 8) | part) >>> 0, 0);
}

function isInIpv6Range(address: bigint, network: bigint, prefix: number): boolean {
  const shift = BigInt(128 - prefix);
  return (address >> shift) === (network >> shift);
}

function ipv6Number(address: string): bigint | undefined {
  if (isIP(address) !== 6) return undefined;

  let value = address.toLowerCase();
  const embeddedIpv4 = value.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (embeddedIpv4?.[1]) {
    const ipv4 = ipv4Number(embeddedIpv4[1]);
    if (ipv4 === undefined) return undefined;
    const high = ((ipv4 >>> 16) & 0xffff).toString(16);
    const low = (ipv4 & 0xffff).toString(16);
    value = value.slice(0, -embeddedIpv4[1].length) + `${high}:${low}`;
  }

  const halves = value.split("::");
  if (halves.length > 2) return undefined;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) {
    return undefined;
  }
  const groups = [...left, ...Array.from({ length: missing }, () => "0"), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) {
    return undefined;
  }
  return groups.reduce((result, group) => (result << 16n) | BigInt(`0x${group}`), 0n);
}

function canonicalAddress(address: string): TargetAddress | undefined {
  const family = isIP(address);
  if (family !== 4 && family !== 6) return undefined;
  if (family === 4) return { address, family: 4 };

  const parsed = ipv6Number(address);
  if (parsed === undefined) return undefined;
  if (parsed >> 32n === 0xffffn) {
    const ipv4 = Number(parsed & 0xffffffffn);
    return {
      address: [
        (ipv4 >>> 24) & 255,
        (ipv4 >>> 16) & 255,
        (ipv4 >>> 8) & 255,
        ipv4 & 255,
      ].join("."),
      family: 4,
    };
  }

  const normalized = new URL(`http://[${address}]/`).hostname.slice(1, -1).toLowerCase();
  return { address: normalized, family: 6 };
}

function isPrivateAddress(address: TargetAddress): boolean {
  if (address.family === 4) {
    const numeric = ipv4Number(address.address);
    return (
      numeric !== undefined &&
      ipv4PrivateRanges.some(([network, prefix]) => isInIpv4Range(numeric, network, prefix))
    );
  }

  const numeric = ipv6Number(address.address);
  return (
    numeric !== undefined &&
    ipv6PrivateRanges.some(([network, prefix]) => isInIpv6Range(numeric, network, prefix))
  );
}

function isHardBlockedAddress(address: TargetAddress): boolean {
  if (address.family === 4) {
    const numeric = ipv4Number(address.address);
    return (
      numeric === undefined ||
      ipv4HardBlockedRanges.some(([network, prefix]) => isInIpv4Range(numeric, network, prefix))
    );
  }

  const numeric = ipv6Number(address.address);
  if (numeric === undefined) return true;
  const globalUnicast = (numeric >> 125n) === 1n;
  const explicitlyPrivate = ipv6PrivateRanges.some(([network, prefix]) =>
    isInIpv6Range(numeric, network, prefix),
  );
  return (
    numeric === metadataIpv6Address ||
    numeric === 0n ||
    (!globalUnicast && !explicitlyPrivate) ||
    ipv6HardBlockedRanges.some(([network, prefix]) => isInIpv6Range(numeric, network, prefix))
  );
}

function rejectTarget(): never {
  throw new LiveValidationError(
    "TARGET_REJECTED",
    "The target is not permitted by the live validation network policy.",
    403,
  );
}

function normalizeOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Live validation origin allowlist contains a malformed URL.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Live validation origin allowlist entries must be plain HTTP(S) origins.");
  }
  return url.origin;
}

export function parseOriginAllowlist(value: string | undefined): ReadonlySet<string> {
  if (!value?.trim()) return new Set();
  return new Set(value.split(",").map((origin) => normalizeOrigin(origin.trim())));
}

export function parsePrivateAddressAllowlist(value: string | undefined): ReadonlySet<string> {
  if (!value?.trim()) return new Set();
  const addresses = value.split(",").map((address) => {
    const canonical = canonicalAddress(address.trim());
    if (!canonical || canonical.family !== isIP(address.trim())) {
      throw new Error("Live validation private-address allowlist contains an invalid IP address.");
    }
    if (!isPrivateAddress(canonical) || isHardBlockedAddress(canonical)) {
      throw new Error("Only exact private or loopback IP addresses can be allowlisted.");
    }
    return canonical.address;
  });
  return new Set(addresses);
}

async function defaultResolveHost(hostname: string): Promise<readonly TargetAddress[]> {
  const results = await lookup(hostname, { all: true, verbatim: true });
  return results.flatMap((result) => {
    const address = canonicalAddress(result.address);
    return address ? [address] : [];
  });
}

function normalizeTargetUrl(input: string): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    rejectTarget();
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.hostname ||
    url.hostname.includes("%")
  ) {
    rejectTarget();
  }
  return url;
}

export async function approveTargetUrl(
  input: string,
  options: TargetPolicyOptions,
): Promise<ApprovedTarget> {
  if (options.allowedOrigins.size === 0) {
    throw new LiveValidationError(
      "LIVE_VALIDATION_DISABLED",
      "Live API validation is disabled because no target origins are allowlisted.",
      503,
    );
  }

  const url = normalizeTargetUrl(input);
  if (!options.allowedOrigins.has(url.origin)) rejectTarget();

  const hostname = url.hostname.startsWith("[")
    ? url.hostname.slice(1, -1)
    : url.hostname;
  const normalizedHostname = hostname.toLowerCase().replace(/\.$/, "");
  const isLocalHostname =
    normalizedHostname === "localhost" ||
    normalizedHostname.endsWith(".localhost") ||
    normalizedHostname === "localhost.localdomain" ||
    normalizedHostname === "ip6-localhost" ||
    normalizedHostname === "ip6-loopback";
  if (
    metadataHostnames.has(normalizedHostname) ||
    normalizedHostname.endsWith(".metadata.google.internal")
  ) {
    rejectTarget();
  }
  const literalAddress = canonicalAddress(hostname);
  let addresses: readonly TargetAddress[];
  if (literalAddress) {
    addresses = [literalAddress];
  } else {
    let timeout: NodeJS.Timeout | undefined;
    try {
      addresses = await Promise.race([
        (options.resolveHost ?? defaultResolveHost)(hostname),
        new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(() => reject(new DnsResolutionTimeout()), DNS_TIMEOUT_MS);
          timeout.unref();
        }),
      ]);
    } catch (error) {
      if (error instanceof DnsResolutionTimeout) {
        throw new LiveValidationError(
          "DNS_TIMEOUT",
          "Target DNS resolution exceeded its configured timeout.",
          504,
        );
      }
      throw new LiveValidationError(
        "DNS_RESOLUTION_FAILED",
        "The target hostname could not be resolved.",
        502,
      );
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }
  if (addresses.length === 0 || addresses.length > MAX_DNS_ADDRESSES) rejectTarget();

  const canonicalAddresses = addresses
    .map((entry) => canonicalAddress(entry.address))
    .filter((entry): entry is TargetAddress => entry !== undefined);
  if (canonicalAddresses.length !== addresses.length) rejectTarget();

  const privateAddresses = canonicalAddresses.filter(isPrivateAddress);
  const publicAddresses = canonicalAddresses.filter(
    (address) => !isPrivateAddress(address) && !isHardBlockedAddress(address),
  );
  if (canonicalAddresses.some(isHardBlockedAddress)) rejectTarget();
  if (privateAddresses.length > 0 && publicAddresses.length > 0) rejectTarget();
  if (isLocalHostname && privateAddresses.length !== canonicalAddresses.length) rejectTarget();

  const allowedPrivateAddresses = options.allowedPrivateAddresses ?? new Set<string>();
  if (
    privateAddresses.some((address) => !allowedPrivateAddresses.has(address.address))
  ) {
    rejectTarget();
  }

  const uniqueAddresses = new Map<string, TargetAddress>();
  for (const address of canonicalAddresses) {
    uniqueAddresses.set(`${address.family}:${address.address}`, address);
  }

  return {
    url,
    addresses: [...uniqueAddresses.values()].sort(
      (left, right) =>
        left.family - right.family ||
        (left.address < right.address ? -1 : left.address > right.address ? 1 : 0),
    ),
  };
}
