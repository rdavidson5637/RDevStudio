import type { Metadata } from "next";
import { LogoRoastApp } from "@/components/logo-roast/LogoRoastApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "Logo Roast",
    description:
      "Upload a PNG, JPG, WebP, or GIF for a written critique. If the roast service is not connected, the page says so.",
    path: "/toolkit/logo-roast",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function LogoRoastPage() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <LogoRoastApp />
      </div>
    </div>
  );
}
