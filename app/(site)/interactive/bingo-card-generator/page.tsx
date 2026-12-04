import { BingoCardGeneratorApp } from "@/components/interactive-tools/bingo/BingoCardGeneratorApp";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Bingo Card Generator",
  description:
    "Generate unique 5x5 bingo cards from your own word list in the browser for meetings, watch parties, or group nights. Free, no sign-up.",
  path: "/interactive/bingo-card-generator",
  useRouteOgImage: true,
});

export default function Page() {
  return (
    <div className="section-padding pt-28">
      <div className="container-wide px-6">
        <BingoCardGeneratorApp />
      </div>
    </div>
  );
}
