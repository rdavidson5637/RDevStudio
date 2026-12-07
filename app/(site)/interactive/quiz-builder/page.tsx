import { QuizBuilderApp } from "@/components/interactive-tools/quiz-builder/QuizBuilderApp";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Quiz Builder",
  description:
    "Draft multiple-choice quiz questions in your browser, export as JSON, and host a live multiplayer night with Pub Quiz. Free, no sign-up.",
  path: "/interactive/quiz-builder",
  useRouteOgImage: true,
});

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <QuizBuilderApp />
      </div>
    </div>
  );
}
