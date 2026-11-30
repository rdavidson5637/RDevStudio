import { getIndexedTools } from "@/lib/business-toolkit/catalog";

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
  { path: "/", lastModified: "2026-11-19" },
  { path: "/services", lastModified: "2026-11-03" },
  { path: "/services/businesses", lastModified: "2026-11-03" },
  { path: "/services/charities", lastModified: "2026-11-19" },
  { path: "/work", lastModified: "2026-11-19" },
  { path: "/work/rvs-cold-brew", lastModified: "2026-10-22" },
  { path: "/work/shelterlink", lastModified: "2026-11-19" },
  { path: "/work/concept-builds", lastModified: "2026-10-22" },
  { path: "/work/uc-caseworker-tool", lastModified: "2026-10-22" },
  { path: "/work/assisi", lastModified: "2026-11-19" },
  { path: "/work/crosskennan", lastModified: "2026-11-19" },
  { path: "/work/rondo", lastModified: "2026-11-19" },
  // TODO(RD-WORKPAGES-01): add { path: "/work/stout-finder", lastModified: "<date>" }
  // when app/(site)/work/stout-finder lands. It does not exist yet.
  { path: "/about", lastModified: "2026-11-19" },
  { path: "/contact", lastModified: "2026-11-03" },
  { path: "/privacy", lastModified: "2026-10-25" },
  { path: "/lab", lastModified: "2026-11-03" },
  { path: "/draft", lastModified: "2026-09-18" },
  { path: "/draft/squad", lastModified: "2026-09-18" },
  { path: "/draft/waivers", lastModified: "2026-09-11" },
  { path: "/draft/league", lastModified: "2026-09-11" },
  { path: "/draft/live", lastModified: "2026-09-11" },
  { path: "/draft/how-it-works", lastModified: "2026-09-18" },
  { path: "/games", lastModified: "2026-10-14" },
  { path: "/games/longest-word", lastModified: "2026-10-14" },
  { path: "/champions-draft", lastModified: "2026-06-08" },
  { path: "/rugby-draft", lastModified: "2026-06-09" },
  { path: "/pub-quiz", lastModified: "2026-09-18" },
  { path: "/interactive", lastModified: "2026-11-03" },
  { path: "/interactive/countdown", lastModified: "2026-07-03" },
  { path: "/interactive/countdown-game", lastModified: "2026-07-03" },
  { path: "/interactive/tier-list-builder", lastModified: "2026-07-03" },
  { path: "/interactive/bracket-builder", lastModified: "2026-07-03" },
  { path: "/interactive/tournament-builder", lastModified: "2026-07-03" },
  { path: "/interactive/random-wheel", lastModified: "2026-07-03" },
  { path: "/interactive/quiz-builder", lastModified: "2026-07-03" },
  { path: "/interactive/bingo-card-generator", lastModified: "2026-07-03" },
  { path: "/toolkit", lastModified: "2026-11-30" },
];

/** Every indexable route: the static list plus the indexed toolkit tools. */
export const SITE_ROUTES: SiteRoute[] = [
  ...STATIC_ROUTES,
  ...getIndexedTools().map((tool) => ({
    path: tool.href,
    lastModified: tool.lastModified,
  })),
];
