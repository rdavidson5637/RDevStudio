import type { Metadata } from "next";
import { SitemapGeneratorApp } from "@/components/sitemap-generator/SitemapGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "Sitemap Generator",
    description: "Paste a list of URLs and download an XML sitemap. It does not crawl the site.",
    path: "/toolkit/sitemap-generator",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <SitemapGeneratorApp />
      </div>
    </div>
  );
}
