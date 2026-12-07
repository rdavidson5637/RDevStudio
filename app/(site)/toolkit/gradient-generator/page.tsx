import type { Metadata } from "next";
import { GradientGeneratorApp } from "@/components/gradient-generator/GradientGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "Gradient Generator",
    description: "Build CSS and Tailwind gradients with live preview.",
    path: "/toolkit/gradient-generator",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <GradientGeneratorApp />
      </div>
    </div>
  );
}
