import { StarsTonightApp } from "@/components/stars/StarsTonightApp";
import { createPageMetadata } from "@/lib/metadata";

export const dynamic = "force-static";

export const metadata = createPageMetadata({
  title: "Stargazing Tonight",
  description:
    "Should you go out stargazing tonight? Hourly low, mid and high cloud from Open-Meteo, moon and twilight calculated on your device, and dark sky sites in Northern Ireland.",
  path: "/stars",
});

export default function StarsPage() {
  return <StarsTonightApp />;
}
