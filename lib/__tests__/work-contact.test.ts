import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CASE_STUDIES, HOME_CASE_SLUGS } from "@/components/studio/case-studies";
import { validateQuoteField } from "@/components/studio/QuoteForm";

const ROOT = process.cwd();

describe("Work section links and status labels", () => {
  it("maps all five homepage carousel slugs to real CASE_STUDIES entries and work page routes", () => {
    expect(HOME_CASE_SLUGS).toEqual([
      "rvs-cold-brew",
      "rondo",
      "shelterlink",
      "crosskennan",
      "assisi",
    ]);

    for (const slug of HOME_CASE_SLUGS) {
      const study = CASE_STUDIES.find((item) => item.slug === slug);
      expect(study, `CASE_STUDIES missing ${slug}`).toBeDefined();
      expect(study?.status.trim().length, `empty status for ${slug}`).toBeGreaterThan(0);

      const pagePath = path.join(ROOT, "app/(site)/work", slug, "page.tsx");
      expect(existsSync(pagePath), `missing route file ${pagePath}`).toBe(true);

      const pageSource = readFileSync(pagePath, "utf8");
      expect(pageSource).toContain(`<CaseStudyView slug="${slug}" />`);
    }
  });

  it("ensures every CASE_STUDIES entry has a real /work/[slug] page file", () => {
    for (const study of CASE_STUDIES) {
      const pagePath = path.join(ROOT, "app/(site)/work", study.slug, "page.tsx");
      expect(existsSync(pagePath), `missing route file for ${study.slug}`).toBe(true);
    }
  });

  it("has no manual statusLabel overrides in app/(site)/page.tsx or WorkCarousel.tsx", () => {
    const homeSource = readFileSync(path.join(ROOT, "app/(site)/page.tsx"), "utf8");
    const carouselSource = readFileSync(
      path.join(ROOT, "components/studio/WorkCarousel.tsx"),
      "utf8",
    );

    expect(homeSource).not.toContain("statusLabel");
    expect(carouselSource).not.toContain("statusLabel");
    expect(carouselSource).toContain("{slideStudy.status}");
  });
});

describe("QuoteForm validation and Formspree wiring", () => {
  it("validates required fields and email format", () => {
    expect(validateQuoteField("name", "")).toBe("Please add your name.");
    expect(validateQuoteField("name", "   ")).toBe("Please add your name.");
    expect(validateQuoteField("name", "Alex")).toBeUndefined();

    expect(validateQuoteField("email", "")).toBe("Please add your email address.");
    expect(validateQuoteField("email", "not-an-email")).toBe(
      "That email address does not look right.",
    );
    expect(validateQuoteField("email", "alex@example.co.uk")).toBeUndefined();

    expect(validateQuoteField("enquiryType", "")).toBe("Pick what you need help with.");
    expect(validateQuoteField("enquiryType", "New website")).toBeUndefined();

    expect(validateQuoteField("message", "")).toBe("Tell me a little about your project.");
    expect(validateQuoteField("message", "Need a five-page site for a cafe.")).toBeUndefined();
  });

  it("keeps Formspree endpoint, POST method, field names, and error reporting intact", () => {
    const source = readFileSync(path.join(ROOT, "components/studio/QuoteForm.tsx"), "utf8");

    expect(source).toContain("https://formspree.io/f/${FORMSPREE_FORM_ID}");
    expect(source).toContain('method: "POST"');
    expect(source).toContain('Accept: "application/json"');
    expect(source).toContain('"Content-Type": "application/json"');
    expect(source).toContain("_gotcha");
    expect(source).toContain("_subject");
    expect(source).toContain('"home-contact"');
    expect(source).toContain('reportFormError(reportForm, "network")');
    expect(source).toContain('reportFormError(reportForm, "formspree")');
  });
});
