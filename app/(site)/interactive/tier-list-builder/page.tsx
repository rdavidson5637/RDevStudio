import { TierListBuilderApp } from "@/components/interactive-tools/tier-list/TierListBuilderApp";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Tier List Builder",
  description:
    "Build S-through-F tier lists in the browser with drag and drop. Add your own items, sort tiers, and settle group debates. Free, no sign-up.",
  path: "/interactive/tier-list-builder",
  useRouteOgImage: true,
});

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <TierListBuilderApp />
      </div>
    </div>
  );
}
