import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";

const privateAddresses = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  privateAddresses.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  privateAddresses.addSubnet(net, prefix, "ipv6");
}

/** Loopback, private, link-local, shared, multicast and reserved ranges. IPv4 inside IPv6 counts too. */
export function isPrivateAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, "").split("%")[0];
  const family = isIP(bare);
  if (family === 0) return true;
  return privateAddresses.check(bare, family === 6 ? "ipv6" : "ipv4");
}

/**
 * The lookup the connection itself uses, so the address checked is the address dialled.
 * Checking first and connecting after would let a hostname change its answer in between.
 */
export const publicOnlyLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "", 0);
    if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
      return callback(new Error("That host can't be scanned."), "", 0);
    }
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** One GET to a public address. Redirects are handed back, not followed. */
export function getPublic(url: URL, userAgent: string, timeoutMs: number): Promise<Response> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  // Node skips the lookup when the host is already an address.
  if (isIP(host) && isPrivateAddress(host)) {
    return Promise.reject(new Error("That host can't be scanned."));
  }
  const client = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = client.request(
      url,
      {
        method: "GET",
        headers: { "User-Agent": userAgent, Accept: "text/html,*/*", "Accept-Encoding": "identity" },
        lookup: publicOnlyLookup,
        signal: AbortSignal.timeout(timeoutMs),
      },
      (message) => {
        const status = message.statusCode ?? 502;
        const headers = new Headers();
        for (const [name, value] of Object.entries(message.headers)) {
          for (const part of Array.isArray(value) ? value : [value]) {
            if (part !== undefined) headers.append(name, part);
          }
        }
        const noBody = status === 204 || status === 205 || status === 304;
        if (noBody) message.resume();
        resolve(
          new Response(noBody ? null : (Readable.toWeb(message) as ReadableStream<Uint8Array>), {
            status,
            headers,
          }),
        );
      },
    );
    request.on("error", reject);
    request.end();
  });
}
