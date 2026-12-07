import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STUDIO_WHATSAPP_URL } from "@/components/studio/content";
import { BUSINESS_PHONE_TEL, WHATSAPP_URL } from "@/lib/constants";

const EXPECTED_BUSINESS_WHATSAPP_URL = "https://wa.me/447519640420";
const SOURCE_DIRS = ["app", "components", "lib", "data"];
const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".md"]);

function walkFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, acc);
    } else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      acc.push(full);
    }
  }
  return acc;
}

describe("WhatsApp business link", () => {
  it("points WHATSAPP_URL at the business number matching BUSINESS_PHONE_TEL", () => {
    const businessDigits = BUSINESS_PHONE_TEL.replace(/^tel:\+/, "");
    expect(WHATSAPP_URL).toBe(EXPECTED_BUSINESS_WHATSAPP_URL);
    expect(WHATSAPP_URL).toBe(`https://wa.me/${businessDigits}`);
  });

  it("derives STUDIO_WHATSAPP_URL from WHATSAPP_URL", () => {
    expect(STUDIO_WHATSAPP_URL.startsWith(`${WHATSAPP_URL}?text=`)).toBe(true);
  });

  it("uses STUDIO_WHATSAPP_URL in site chrome (header/footer), home contact and /contact", () => {
    const checkedFiles = [
      "components/studio/SiteChrome.tsx",
      "app/(site)/page.tsx",
      "app/(site)/contact/page.tsx",
    ];
    for (const rel of checkedFiles) {
      const source = readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(source, rel).toContain("STUDIO_WHATSAPP_URL");
      expect(source, rel).not.toMatch(/wa\.me\//i);
    }
  });

  it("has no hardcoded WhatsApp links to any other number", () => {
    const root = process.cwd();
    const matches: string[] = [];

    for (const dir of SOURCE_DIRS) {
      const absDir = path.join(root, dir);
      let files: string[];
      try {
        files = walkFiles(absDir);
      } catch {
        continue;
      }

      for (const file of files) {
        const content = readFileSync(file, "utf8");
        const waLinks = content.match(/https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send\?phone=)[0-9]+/gi) ?? [];
        for (const link of waLinks) {
          if (link.toLowerCase() !== EXPECTED_BUSINESS_WHATSAPP_URL) {
            matches.push(`${path.relative(root, file)}: unexpected WhatsApp target`);
          }
        }
      }
    }

    expect(matches).toEqual([]);
  });
});
