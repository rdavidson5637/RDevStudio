import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/llms.txt/route";
import { buildLlmsTxt, LLMS_TXT_PATHS } from "@/lib/llms-txt";

function pageExists(routePath: string): boolean {
  return ["(site)", "(game)"].some((group) =>
    existsSync(path.join(process.cwd(), "app", group, routePath, "page.tsx")),
  );
}

describe("/llms.txt", () => {
  it("serves plain text that starts with the site name", async () => {
    const res = GET();
    expect(res.headers.get("Content-Type")).toContain("text/plain");
    expect((await res.text()).startsWith("# RDev Studio\n")).toBe(true);
  });

  it("only links to pages that exist", () => {
    for (const p of LLMS_TXT_PATHS) expect(pageExists(p), p).toBe(true);
  });

  it("uses www links and follows the copy rules", () => {
    const text = buildLlmsTxt();
    for (const [, link] of text.matchAll(/\]\((https?:\/\/[^)]+)\)/g)) {
      expect(link.startsWith("https://www.rdevstudio.co.uk") || link.startsWith("https://stoutfinder.com"), link).toBe(true);
    }
    expect(text).not.toMatch(/—/); // no em dashes
    expect(text).not.toMatch(/£|\bprice/i); // the site shows no prices
  });
});
