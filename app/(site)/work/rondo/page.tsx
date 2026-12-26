import { CaseStudyView } from "@/components/studio/CaseStudyView";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Rondo",
  description:
    "Free coaching app for grassroots football teams. Availability, training plans, match day and subs. Built for Grove United 3rds, in testing.",
  path: "/work/rondo",
  useRouteOgImage: true,
});

export default function RondoCaseStudyPage() {
  return <CaseStudyView slug="rondo" />;
}
