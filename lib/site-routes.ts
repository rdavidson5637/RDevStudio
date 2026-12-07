import { getIndexedTools } from "@/lib/business-toolkit/catalog";
import { getAllBeaches } from "@/lib/swim/beaches";

export type SiteRoute = {
  /** Path from the site root, e.g. "/work/rondo". */
  path: string;
  /**
   * Hand-set date (YYYY-MM-DD). Bump it when the page content changes.
   * Do not stamp these with the build time.
   */
  lastModified: string;
};

/**
 * Indexable pages, in sitemap order. This list is the source of truth for
 * app/sitemap.ts. Only list routes that exist and are meant to be indexed.
 *
 * Left out on purpose:
 * - /hire: noindex until Ryan decides. When he does, add
 *   { path: "/hire", lastModified: "<date>" } here.
 * - /hire/rudi, /covers (dev), /gig-radar and /guitar-lab (noindex),
 *   dynamic routes (/draft/player/[id], /pub-quiz/[gameId]).
 * - Toolkit tools with indexed: false in lib/business-toolkit/catalog.ts.
 */
const STATIC_ROUTES: SiteRoute[] = [
  { path: "/", lastModified: "2026-12-04" },
  { path: "/services", lastModified: "2026-12-04" },
  { path: "/services/businesses", lastModified: "2026-12-04" },
  { path: "/services/charities", lastModified: "2026-12-04" },
  { path: "/work", lastModified: "2026-12-04" },
  { path: "/work/rvs-cold-brew", lastModified: "2026-12-04" },
  { path: "/work/shelterlink", lastModified: "2026-12-04" },
  { path: "/work/concept-builds", lastModified: "2026-12-04" },
  { path: "/work/uc-caseworker-tool", lastModified: "2026-12-04" },
  { path: "/work/assisi", lastModified: "2026-12-04" },
  { path: "/work/crosskennan", lastModified: "2026-12-04" },
  { path: "/work/rondo", lastModified: "2026-12-04" },
  { path: "/work/stout-finder", lastModified: "2026-12-04" },
  { path: "/about", lastModified: "2026-11-25" },
  { path: "/contact", lastModified: "2026-11-25" },
  { path: "/privacy", lastModified: "2026-10-25" },
  { path: "/lab", lastModified: "2026-11-04" },
  { path: "/draft", lastModified: "2026-12-04" },
  { path: "/draft/squad", lastModified: "2026-09-18" },
  { path: "/draft/waivers", lastModified: "2026-09-11" },
  { path: "/draft/league", lastModified: "2026-09-11" },
  { path: "/draft/live", lastModified: "2026-09-11" },
  { path: "/draft/how-it-works", lastModified: "2026-09-18" },
  { path: "/games", lastModified: "2026-12-04" },
  { path: "/games/longest-word", lastModified: "2026-12-04" },
  { path: "/champions-draft", lastModified: "2026-12-04" },
  { path: "/rugby-draft", lastModified: "2026-12-04" },
  { path: "/pub-quiz", lastModified: "2026-12-04" },
  { path: "/interactive", lastModified: "2026-12-04" },
  { path: "/interactive/countdown", lastModified: "2026-07-03" },
  { path: "/interactive/countdown-game", lastModified: "2026-07-03" },
  { path: "/interactive/tier-list-builder", lastModified: "2026-12-04" },
  { path: "/interactive/bracket-builder", lastModified: "2026-12-04" },
  { path: "/interactive/tournament-builder", lastModified: "2026-12-04" },
  { path: "/interactive/random-wheel", lastModified: "2026-12-04" },
  { path: "/interactive/quiz-builder", lastModified: "2026-12-04" },
  { path: "/interactive/bingo-card-generator", lastModified: "2026-12-04" },
  { path: "/toolkit", lastModified: "2026-12-04" },
  { path: "/stars", lastModified: "2026-12-04" },
  { path: "/swim", lastModified: "2026-12-07" },
];

const SWIM_BEACH_LAST_MODIFIED = "2026-12-07";

/** Every indexable route: static pages, indexed toolkit tools and Sea Swim beach pages. */
export const SITE_ROUTES: SiteRoute[] = [
  ...STATIC_ROUTES,
  ...getIndexedTools().map((tool) => ({
    path: tool.href,
    lastModified: tool.lastModified,
  })),
  ...getAllBeaches().map((beach) => ({
    path: `/swim/${beach.slug}`,
    lastModified: SWIM_BEACH_LAST_MODIFIED,
  })),
];
