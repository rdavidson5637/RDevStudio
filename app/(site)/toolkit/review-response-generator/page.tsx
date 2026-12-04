import type { Metadata } from "next";
import { ReviewResponseGeneratorApp } from "@/components/review-response/ReviewResponseGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "Review Response Generator",
    description:
      "Paste a review and get a short draft that quotes it. Read the draft before you post it.",
    path: "/toolkit/review-response-generator",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <ReviewResponseGeneratorApp />
      </div>
    </div>
  );
}
