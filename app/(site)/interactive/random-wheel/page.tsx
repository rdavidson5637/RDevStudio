import { RandomWheelApp } from "@/components/interactive-tools/random-wheel/RandomWheelApp";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Random Wheel",
  description:
    "Add names or options, spin the wheel in your browser, and let chance pick a random winner for raffles or forfeits. Free, no sign-up.",
  path: "/interactive/random-wheel",
  useRouteOgImage: true,
});

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <RandomWheelApp />
      </div>
    </div>
  );
}
