import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { BUSINESS_TOOLS } from "@/lib/business-toolkit/catalog";
import { createPageMetadata } from "@/lib/metadata";
import { SITE_URL } from "@/lib/site";
import { SITE_ROUTES } from "@/lib/site-routes";
import { getAllBeaches, getBeachBySlug } from "@/lib/swim/beaches";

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
  if (routePath.startsWith("/swim/")) {
    const slug = routePath.slice("/swim/".length);
    if (slug && !slug.includes("/") && getBeachBySlug(slug)) {
      const dynamicFile = path.join(process.cwd(), "app", "(site)", "swim", "[slug]", "page.tsx");
      if (existsSync(dynamicFile)) return dynamicFile;
    }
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

  it("includes /swim and all 187 /swim/[slug] pages in the sitemap as indexable showcase routes", () => {
    const paths = new Set(SITE_ROUTES.map((route) => route.path));
    expect(paths.has("/swim")).toBe(true);
    const beaches = getAllBeaches();
    expect(beaches).toHaveLength(187);
    for (const beach of beaches) {
      expect(paths.has(`/swim/${beach.slug}`), beach.slug).toBe(true);
    }
    const sitemapUrls = new Set(sitemap().map((entry) => entry.url));
    expect(sitemapUrls.has(`${SITE_URL}/swim`)).toBe(true);
    expect(sitemapUrls.has(`${SITE_URL}/swim/portrush-whiterocks`)).toBe(true);
    expect(sitemapUrls.has(`${SITE_URL}/swim/dun-laoghaire-baths`)).toBe(true);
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

  it("keeps /hire marked noindex while Ryan's indexing decision is open", () => {
    const hirePage = pageFileFor("/hire");
    expect(hirePage).toBeDefined();
    const source = readFileSync(hirePage as string, "utf8");
    expect(source).toMatch(/robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  });

  it("advertises the www sitemap in robots.txt and allows crawling", () => {
    const config = robots();
    expect(config.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    expect(config.rules).toEqual({ userAgent: "*", allow: "/" });
  });

  it("never lists a noindex route in the sitemap", () => {
    for (const route of SITE_ROUTES) {
      const file = pageFileFor(route.path);
      expect(file, route.path).toBeDefined();
      const source = readFileSync(file as string, "utf8");
      expect(/robots:\s*\{\s*index:\s*false/.test(source), route.path).toBe(false);
    }
  });

  it("never duplicates the RDev Studio title suffix in route metadata", () => {
    const pubQuizLayout = readFileSync(
      path.join(process.cwd(), "app", "(game)", "pub-quiz", "layout.tsx"),
      "utf8",
    );
    expect(pubQuizLayout).toContain("createPageMetadata(");
    expect(pubQuizLayout).not.toContain("| RDev Studio");
  });

  it("uses useRouteOgImage on every route group page with a colocated opengraph-image.tsx", () => {
    const ogFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name === "opengraph-image.tsx") ogFiles.push(full);
      }
    };
    walk(path.join(process.cwd(), "app", "(site)"));

    expect(ogFiles.length).toBeGreaterThan(0);
    for (const ogFile of ogFiles) {
      const pageFile = path.join(path.dirname(ogFile), "page.tsx");
      expect(existsSync(pageFile), ogFile).toBe(true);
      const source = readFileSync(pageFile, "utf8");
      expect(source, pageFile).toContain("useRouteOgImage: true");
      expect(source, pageFile).not.toMatch(/ogImage:\s*["'][^"']*opengraph-image["']/);
    }
  });

  it("omits explicit OG images only when useRouteOgImage is set", () => {
    const defaultMeta = createPageMetadata({
      title: "About",
      description: "About RDev Studio.",
      path: "/about",
    });
    expect(defaultMeta.openGraph?.images).toBeDefined();
    expect(defaultMeta.twitter?.images).toBeDefined();

    const routeOgMeta = createPageMetadata({
      title: "Rondo",
      description: "Grassroots football coaching app.",
      path: "/work/rondo",
      useRouteOgImage: true,
    });
    expect(routeOgMeta.openGraph?.images).toBeUndefined();
    expect(routeOgMeta.twitter?.images).toBeUndefined();
  });
});
