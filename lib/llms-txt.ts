import { CONTACT_EMAIL, STOUT_FINDER } from "@/lib/constants";
import { SITE_URL } from "@/lib/site";

// /llms.txt (https://llmstxt.org): a plain-text map of the site for AI
// assistants. Descriptions are taken from each page's own meta description,
// so nothing here says more than the page does. No prices: the site shows none.

type Entry = { title: string; path: string; note: string };

const url = (path: string) => (path.startsWith("http") ? path : `${SITE_URL}${path}`);

const STUDIO: Entry[] = [
  {
    title: "Services",
    path: "/services",
    note: "Website design, care plans, social media, and content for Northern Ireland small businesses and charities. Fixed quotes, built in Carrickfergus.",
  },
  {
    title: "For local businesses",
    path: "/services/businesses",
    note: "Fixed-quote websites for NI plumbers, HVAC firms, dentists, salons and local services. Optional care plan, social and content.",
  },
  {
    title: "For charities",
    path: "/services/charities",
    note: "Registered charities in Northern Ireland get the same website, social media, and content packages free. Animal rescues and community groups welcome.",
  },
  {
    title: "Work",
    path: "/work",
    note: "Client and charity case studies, plus local-business concept builds.",
  },
  {
    title: "Contact",
    path: "/contact",
    note: "Projects for NI businesses and charities. Every job gets a fixed quote in writing first.",
  },
];

const PERSON: Entry[] = [
  {
    title: "About",
    path: "/about",
    note: "Ryan Davidson, designer and developer behind RDev Studio. Based in Carrickfergus.",
  },
  {
    title: "CV and how the projects are built",
    path: "/hire",
    note: "Qualifications, experience, the stack, and the hard problem in each project.",
  },
];

const PRODUCTS: Entry[] = [
  {
    title: "The Lab",
    path: "/lab",
    note: "Games, tools, and web products Ryan builds and runs outside client work. Free in the browser.",
  },
  {
    title: "Stout Finder",
    path: STOUT_FINDER.href,
    note: "Which pubs have Beamish, Guinness, Murphy's and the rest on, and when someone last checked.",
  },
  {
    title: "Draft Analyser",
    path: "/draft",
    note: "Fantasy Premier League Draft analyser: squad board, availability, waiver wire and league view, built on public FPL data.",
  },
  {
    title: "Games",
    path: "/games",
    note: "Free browser games: Champions Draft, Rugby Draft, Pub Quiz and Longest Word. No ads, no sign-up.",
  },
  {
    title: "Stargazing Tonight",
    path: "/stars",
    note: "Cloud score, best dark window, moon, ISS passes, planets and meteor showers for a chosen place.",
  },
  {
    title: "Sea Swim Checker",
    path: "/swim",
    note: "Red, Amber or Green for designated bathing waters across Ireland and Northern Ireland.",
  },
  {
    title: "Toolkit",
    path: "/toolkit",
    note: "Free checks for small business websites and Google listings.",
  },
];

const section = (heading: string, entries: Entry[]) =>
  [`## ${heading}`, "", ...entries.map((e) => `- [${e.title}](${url(e.path)}): ${e.note}`)].join("\n");

/** Every internal path listed, for tests. */
export const LLMS_TXT_PATHS = [...STUDIO, ...PERSON, ...PRODUCTS]
  .map((e) => e.path)
  .filter((p) => p.startsWith("/"));

export function buildLlmsTxt(): string {
  return [
    "# RDev Studio",
    "",
    "> One-person web studio run by Ryan Davidson in Carrickfergus, Northern Ireland. Websites and web apps for Northern Ireland businesses and charities. The site also hosts free games and tools he builds and runs.",
    "",
    "- Every job gets a fixed quote in writing. 50% up front, 50% at launch.",
    "- At launch the client owns the domain, the content and the code.",
    "- Registered charities get their site free.",
    `- Email: ${CONTACT_EMAIL}`,
    "",
    section("Studio", STUDIO),
    "",
    section("Ryan Davidson", PERSON),
    "",
    section("Products and games", PRODUCTS),
    "",
  ].join("\n");
}
