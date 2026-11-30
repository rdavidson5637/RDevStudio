import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import sitemap from "@/app/sitemap";
import { BUSINESS_TOOLS } from "@/lib/business-toolkit/catalog";
import { SITE_URL } from "@/lib/site";
import { SITE_ROUTES } from "@/lib/site-routes";

const KEPT_TOOLS = [
  "website-grader",
  "google-business-profile-audit",
  "seo-checker",
  "accessibility-checker",
  "ai-landing-page-auditor",
];

const ROUTE_GROUPS = ["(site)", "(game)"];

function pageFileFor(routePath: string): string | undefined {
  for (const group of ROUTE_GROUPS) {
    const file = path.join(process.cwd(), "app", group, routePath, "page.tsx");
    if (existsSync(file)) return file;
  }
  return undefined;
}

describe("site routes and sitemap", () => {
  it("has no duplicate paths", () => {
    const paths = SITE_ROUTES.map((route) => route.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("only lists routes that have a page", () => {
    for (const route of SITE_ROUTES) {
      expect(pageFileFor(route.path), route.path).toBeDefined();
    }
  });

  it("uses hand-set YYYY-MM-DD dates", () => {
    for (const route of SITE_ROUTES) {
      expect(route.lastModified, route.path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("leaves /hire out while it is noindex", () => {
    expect(SITE_ROUTES.some((route) => route.path === "/hire")).toBe(false);
  });

  it("builds every URL on www", () => {
    for (const entry of sitemap()) {
      expect(entry.url.startsWith("https://www.rdevstudio.co.uk")).toBe(true);
      expect(entry.url.startsWith(SITE_URL)).toBe(true);
    }
  });

  it("lists exactly the five kept toolkit tools", () => {
    const toolPaths = SITE_ROUTES.map((route) => route.path).filter(
      (p) => p.startsWith("/toolkit/"),
    );
    expect(toolPaths.sort()).toEqual(
      KEPT_TOOLS.map((slug) => `/toolkit/${slug}`).sort(),
    );
  });

  it("marks every de-indexed tool page as noindex", () => {
    for (const tool of BUSINESS_TOOLS) {
      const file = pageFileFor(tool.href);
      expect(file, tool.href).toBeDefined();
      const source = readFileSync(file as string, "utf8");
      const noindex = /robots:\s*\{\s*index:\s*false/.test(source);
      expect(noindex, tool.href).toBe(tool.indexed === false);
    }
  });
});
