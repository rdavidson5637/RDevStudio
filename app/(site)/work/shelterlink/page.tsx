import { CaseStudyView } from "@/components/studio/CaseStudyView";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "ShelterLink",
  description:
    "Volunteer rotas, roles, and an admin dashboard for Assisi Animal Sanctuary.",
  path: "/work/shelterlink",
  useRouteOgImage: true,
});

export default function ShelterLinkCaseStudyPage() {
  return <CaseStudyView slug="shelterlink" />;
}
