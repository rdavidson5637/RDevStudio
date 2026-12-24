import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SITE_NAV_ITEMS } from "@/components/studio/SiteNav";
import { LAB_NAV_LINKS } from "@/lib/constants";

const ROOT = process.cwd();

describe("Homepage and navigation Stars and Swim links", () => {
  it("keeps Stars and Swim out of the header nav (they live on /lab)", () => {
    const hrefs = SITE_NAV_ITEMS.map((item) => item.href as string);
    expect(hrefs).not.toContain("/stars");
    expect(hrefs).not.toContain("/swim");
  });

  it("lists Stars and Swim on The Lab page", () => {
    const labSource = readFileSync(path.join(ROOT, "app/(site)/lab/page.tsx"), "utf8");
    expect(labSource).toContain('href: "/stars"');
    expect(labSource).toContain('href: "/swim"');
    expect(labSource).not.toMatch(/safe to swim|safety rating|swim safety/i);
  });

  it("includes Stars and Swim in the footer Games and tools nav", () => {
    expect(LAB_NAV_LINKS).toContainEqual({ href: "/stars", label: "Stars" });
    expect(LAB_NAV_LINKS).toContainEqual({ href: "/swim", label: "Swim" });
  });

  it("lists Stargazing Tonight and Sea Swim Checker in the homepage Lab section without safety claims", () => {
    const homeSource = readFileSync(path.join(ROOT, "app/(site)/page.tsx"), "utf8");

    expect(homeSource).toContain('title: "Stargazing Tonight"');
    expect(homeSource).toContain('href: "/stars"');
    expect(homeSource).toContain(
      "Is it worth going out tonight? Cloud, moon, ISS passes and dark sky sites for Belfast and beyond.",
    );

    expect(homeSource).toContain('title: "Sea Swim Checker"');
    expect(homeSource).toContain('href: "/swim"');
    expect(homeSource).toContain(
      "Red, Amber or Green ratings for 187 designated beaches in Ireland and Northern Ireland.",
    );

    // Every page that shows the Swim card has to say the thresholds are not signed off.
    const labSource = readFileSync(path.join(ROOT, "app/(site)/lab/page.tsx"), "utf8");
    for (const source of [homeSource, labSource]) {
      expect(source).toContain("The thresholds are starting values, not signed off yet.");
    }

    // Swim card must not make safety claims while thresholds remain un-signed-off
    expect(homeSource).not.toMatch(/safe to swim|safety rating|swim safety/i);
  });
});
