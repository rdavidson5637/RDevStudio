import { CaseStudyView } from "@/components/studio/CaseStudyView";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Stout Finder",
  description:
    "Which stouts are on in which pub, from pints people log themselves. Ryan Davidson's own app, live at stoutfinder.com.",
  path: "/work/stout-finder",
  ogImage: "/work/stout-finder/opengraph-image",
});

export default function StoutFinderCaseStudyPage() {
  return <CaseStudyView slug="stout-finder" />;
}
