import type { Metadata } from "next";
import { SwimBeachDirectory } from "@/components/swim/SwimBeachDirectory";
import { SwimDataFooter } from "@/components/swim/SwimDataFooter";
import { createPageMetadata } from "@/lib/metadata";
import { getAllBeaches, getSeedMetadata } from "@/lib/swim/beaches";

export const dynamic = "force-static";

const baseMetadata = createPageMetadata({
  title: "Sea Swim Beach Directory",
  description:
    "Designated bathing waters across Ireland and Northern Ireland from EPA Ireland and OpenDataNI (DAERA), with coordinates, facing bearings and live Open-Meteo marine and weather data.",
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
      <SwimDataFooter />
    </>
  );
}
