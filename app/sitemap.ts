import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";
import { SITE_ROUTES } from "@/lib/site-routes";

// Entries come from lib/site-routes.ts. Add or date routes there, not here.
export default function sitemap(): MetadataRoute.Sitemap {
  return SITE_ROUTES.map(({ path, lastModified }) => ({
    url: path === "/" ? SITE_URL : `${SITE_URL}${path}`,
    lastModified,
  }));
}
