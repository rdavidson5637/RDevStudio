import { getToolBySlug } from "@/lib/business-toolkit/catalog";
import { OG_CONTENT_TYPE, OG_SIZE, toolOgImage } from "@/lib/og-image";

const tool = getToolBySlug("colour-palette-generator");

// Next made this one picture on request, where its font file isn't packed. Make it at build time.
export const dynamic = "force-static";

export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = tool ? tool.title : "Free tool";

export default function Image() {
  return toolOgImage(tool?.title ?? "Free tool", "Free business tool");
}
