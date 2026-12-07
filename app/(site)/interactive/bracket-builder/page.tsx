import { BracketBuilderApp } from "@/components/interactive-tools/bracket/BracketBuilderApp";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Bracket Builder",
  description:
    "Build an 8-team single-elimination knockout bracket in the browser and tap winners round by round to crown a champion. Free, no sign-up.",
  path: "/interactive/bracket-builder",
  useRouteOgImage: true,
});

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <BracketBuilderApp />
      </div>
    </div>
  );
}
