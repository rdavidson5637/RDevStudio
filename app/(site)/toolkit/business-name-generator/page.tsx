import type { Metadata } from "next";
import { BusinessNameGeneratorApp } from "@/components/business-name/BusinessNameGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "Business Name Generator",
    description:
      "Shuffle name ideas from your keywords and the industry. It does not check if a name is free.",
    path: "/toolkit/business-name-generator",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <BusinessNameGeneratorApp />
      </div>
    </div>
  );
}
