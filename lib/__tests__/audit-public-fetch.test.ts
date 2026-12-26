import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dns: Record<string, string[]> = {};
const pages: Record<string, { status: number; headers?: Record<string, string>; body?: string }> = {};
const reached: string[] = [];

vi.mock("node:dns", () => ({
  lookup: (host: string, _options: unknown, done: (e: Error | null, a?: unknown) => void) =>
    dns[host]
      ? done(null, dns[host].map((address) => ({ address, family: address.includes(":") ? 6 : 4 })))
      : done(new Error("ENOTFOUND")),
}));

// Stands in for the socket: asks the lookup it was given, exactly as Node does.
vi.mock("node:http", () => ({
  default: {
    request: (
      url: URL,
      options: { lookup: (h: string, o: object, cb: (e: Error | null) => void) => void },
      onResponse: (m: unknown) => void,
    ) => {
      const request = Object.assign(new EventEmitter(), {
        end: () =>
          options.lookup(url.hostname, { all: true }, (error) => {
            if (error) return void request.emit("error", error);
            reached.push(url.hostname);
            const page = pages[url.hostname];
            onResponse(
              Object.assign(Readable.from([Buffer.from(page.body ?? "")]), {
                statusCode: page.status,
                headers: page.headers ?? {},
              }),
            );
          }),
      });
      return request;
    },
  },
}));

import { GET } from "@/app/api/audit/route";
import { fetchSignals } from "@/lib/audit-tools/analyze";
import { isPrivateAddress } from "@/lib/audit-tools/public-fetch";
import { resetMemoryLimits } from "@/lib/rate-limit";

beforeEach(() => {
  reached.length = 0;
  resetMemoryLimits();
  dns["good.test"] = ["93.184.216.34"];
  dns["inside.test"] = ["127.0.0.1"];
  dns["mixed.test"] = ["93.184.216.34", "10.0.0.5"];
  pages["good.test"] = { status: 200, body: "<!doctype html><title>Good site here</title>" };
});

describe("isPrivateAddress", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0",
    "::1", "::", "fe80::1", "fd00::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "[::1]", "not-an-address",
  ])("refuses %s", (address) => expect(isPrivateAddress(address)).toBe(true));

  it.each(["93.184.216.34", "172.32.0.1", "2606:2800:220:1::1"])("allows %s", (address) =>
    expect(isPrivateAddress(address)).toBe(false),
  );
});

describe("website checker", () => {
  it("reads a public site", async () => {
    expect((await fetchSignals("http://good.test")).title).toBe("Good site here");
  });

  it("refuses a hostname that points at a private address", async () => {
    await expect(fetchSignals("http://inside.test")).rejects.toThrow("can't be scanned");
    await expect(fetchSignals("http://mixed.test")).rejects.toThrow("can't be scanned");
    expect(reached).toEqual([]);
  });

  it("checks again on a redirect", async () => {
    pages["good.test"] = { status: 302, headers: { location: "http://inside.test/admin" } };
    await expect(fetchSignals("http://good.test")).rejects.toThrow("can't be scanned");
    expect(reached).toEqual(["good.test"]);
  });

  it("answers the 11th request in ten minutes with a 429", async () => {
    const call = () =>
      GET(
        new Request("http://localhost/api/audit?url=http://good.test", {
          headers: { "x-forwarded-for": "203.0.113.9" },
        }),
      );
    for (let i = 0; i < 10; i += 1) expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(429);
  });
});
