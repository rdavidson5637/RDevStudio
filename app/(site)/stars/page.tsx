import { StarsTonightApp } from "@/components/stars/StarsTonightApp";
import { createPageMetadata } from "@/lib/metadata";

export const dynamic = "force-static";

export const metadata = createPageMetadata({
  title: "Stargazing Tonight",
  description:
    "Should you go out stargazing tonight? Cloud score, best 2-hour window, moon, visible ISS passes, constellations, planets tonight, upcoming meteor showers, a dark-sky calendar and NI dark sky sites.",
  path: "/stars",
});

export default function StarsPage() {
  return <StarsTonightApp />;
}
