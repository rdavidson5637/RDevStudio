import { SwimBeachDirectory } from "@/components/swim/SwimBeachDirectory";
import { SwimDataFooter } from "@/components/swim/SwimDataFooter";
import { createPageMetadata } from "@/lib/metadata";
import { getAllBeaches, getSeedMetadata } from "@/lib/swim/beaches";

export const dynamic = "force-static";

export const metadata = createPageMetadata({
  title: "Sea Swim Beach Directory",
  description:
    "Designated bathing waters across Ireland and Northern Ireland from EPA Ireland and OpenDataNI (DAERA), with coordinates, facing bearings and live Open-Meteo marine and weather data.",
  path: "/swim",
});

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
