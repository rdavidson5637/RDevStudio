import type { Metadata } from "next";
import { RobotsTxtGeneratorApp } from "@/components/robots-generator/RobotsTxtGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "robots.txt Generator",
    description:
      "Build and download a robots.txt file with allow, disallow, and sitemap rules.",
    path: "/toolkit/robots-txt-generator",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <RobotsTxtGeneratorApp />
      </div>
    </div>
  );
}
