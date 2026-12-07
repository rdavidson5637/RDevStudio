import type { Metadata } from "next";
import { SwimBeachDirectory } from "@/components/swim/SwimBeachDirectory";
import { SwimDataFooter } from "@/components/swim/SwimDataFooter";
import { SwimRatingRules } from "@/components/swim/SwimRatingRules";
import { createPageMetadata } from "@/lib/metadata";
import { getAllBeaches, getSeedMetadata } from "@/lib/swim/beaches";

export const dynamic = "force-static";

const baseMetadata = createPageMetadata({
  title: "Sea Swim: beach ratings for Ireland and Northern Ireland",
  description:
    "Red, Amber or Green for designated bathing waters across Ireland and Northern Ireland, from EPA, DAERA, Open-Meteo, Marine Institute and ADMIRALTY data.",
  path: "/swim",
});

export const metadata: Metadata = {
  ...baseMetadata,
  // Kept noindex until Ryan clears the SWIM-UI-01 thresholds gate.
  robots: {
    index: false,
    follow: false,
  },
};

export default function SwimDirectoryPage() {
  const beaches = getAllBeaches();
  const seedMetadata = getSeedMetadata();

  return (
    <>
      <SwimBeachDirectory beaches={beaches} metadata={seedMetadata} />
      <SwimRatingRules />
      <SwimDataFooter />
    </>
  );
}
