import { TournamentBuilderApp } from "@/components/interactive-tools/tournament/TournamentBuilderApp";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Tournament Builder",
  description:
    "Split 8 teams into tournament groups in the browser for local leagues and pub tournaments. Free interactive tool from RDev Studio, no sign-up.",
  path: "/interactive/tournament-builder",
  useRouteOgImage: true,
});

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <TournamentBuilderApp />
      </div>
    </div>
  );
}
