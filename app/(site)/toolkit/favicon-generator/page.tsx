import type { Metadata } from "next";
import { FaviconGeneratorApp } from "@/components/favicon-generator/FaviconGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "Favicon Generator",
    description: "Upload an image and download PNG favicons at 16, 32, 180, and 512 pixels.",
    path: "/toolkit/favicon-generator",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <FaviconGeneratorApp />
      </div>
    </div>
  );
}
