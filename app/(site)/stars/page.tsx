import { StarsTonightApp } from "@/components/stars/StarsTonightApp";
import { createPageMetadata } from "@/lib/metadata";

export const dynamic = "force-static";

export const metadata = createPageMetadata({
  title: "Stargazing Tonight",
  description:
    "Should you go out stargazing tonight? One-answer score, best 2-hour window, hourly cloud cover from Open-Meteo, moon and twilight, visible ISS passes, and dark sky sites in Northern Ireland.",
  path: "/stars",
});

export default function StarsPage() {
  return <StarsTonightApp />;
}
