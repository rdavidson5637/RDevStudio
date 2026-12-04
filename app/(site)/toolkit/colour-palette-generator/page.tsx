import type { Metadata } from "next";
import { ColourPaletteGeneratorApp } from "@/components/colour-palette/ColourPaletteGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

// Noindex: kept live but out of search, the sitemap and the /toolkit index
// (indexed: false in lib/business-toolkit/catalog.ts).
export const metadata: Metadata = {
  ...createPageMetadata({
    title: "Colour Palette Generator",
    description: "Generate harmonious colour palettes from a base hex colour.",
    path: "/toolkit/colour-palette-generator",
    useRouteOgImage: true,
  }),
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <ColourPaletteGeneratorApp />
      </div>
    </div>
  );
}
