import { SwimBeachDirectory } from "@/components/swim/SwimBeachDirectory";
import { SwimDataFooter } from "@/components/swim/SwimDataFooter";
import { SwimRatingRules } from "@/components/swim/SwimRatingRules";
import { createPageMetadata } from "@/lib/metadata";
import { getAllBeaches, getSeedMetadata } from "@/lib/swim/beaches";

export const dynamic = "force-static";

export const metadata = createPageMetadata({
  title: "Sea Swim: beach ratings for Ireland and Northern Ireland",
  description:
    "Red, Amber or Green for designated bathing waters across Ireland and Northern Ireland, from EPA, DAERA, Open-Meteo, Marine Institute and ADMIRALTY data.",
  path: "/swim",
});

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
