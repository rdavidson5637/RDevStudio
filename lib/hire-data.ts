import { CONTACT_EMAIL } from "@/lib/constants";

export const HIRE_CHAOS_TRANSITION = "Still here? Fine. Here's the rest.";

export const HIRE_MILESTONES_TITLE = "Milestones";

/** Employers email Ryan directly. The contact form asks about website projects. */
export const HIRE_ROLE_MAILTO = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Developer role")}`;
export const HIRE_CV_MAILTO = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("CV request")}`;

export const HIRE_TAGLINE = "Full-stack developer who builds with AI";

export const HIRE_PROFILE =
  "Software developer. MSc Software Development, Queen's University Belfast - Commendation. Genuine interest in product design, particularly where technology meets real human behaviour. I've built ShelterLink in close collaboration with Assisi Animal Sanctuary, making every UX decision myself. I also run RDev Studio, serving local NI businesses. I work extensively with AI tools including Cursor and Claude to stay focused on what actually matters: solving the right problem well.";

export const HIRE_STATS = [
  "MSc Software Development, Queen's University Belfast - Commendation",
  "BSc Forensic Science (LJMU)",
  "ShelterLink dissertation project",
] as const;

export const HIRE_ABOUT_POINTS = [
  "MSc with Commendation, completed while working full time",
  "End-to-end UX and product ownership",
  "Real client work through RDev Studio",
  "AI-assisted development in production workflows",
] as const;

export const HIRE_QUALIFICATIONS = [
  {
    year: "2024 - 2026",
    title: "MSc Software Development",
    institution: "Queen's University Belfast",
    detail:
      "Graduated with Commendation. Modules in relational databases, web development, cloud computing, Agile, and data analytics. Individual project: ShelterLink - built end-to-end as a real-world product for a Belfast charity.",
  },
  {
    year: "2020 - 2024",
    title: "BSc Forensic Science",
    institution: "Liverpool John Moores University",
    detail:
      "Graduated June 2024. Analytical, evidence-based degree developing rigorous problem-solving and attention to detail.",
  },
] as const;

export const HIRE_EXPERIENCE = {
  current: {
    title:
      "Administrative Officer, Northern Ireland Civil Service (Department for Communities)",
    period: "Aug 2025 - present",
    summary: "Permanent from Nov 2026. Caseload of 1,700+ claimants.",
  },
  earlier: "Earlier: Tesco, Amazon, Liverpool City Council (poll clerk), 2020-2025.",
} as const;

export type HireProjectLink = {
  label: string;
  href: string;
  external: boolean;
};

export type HireProject = {
  id: string;
  tag: string;
  title: string;
  /** What it is, in one line. */
  description: string;
  /** Status label. Only what Ryan has said is true. */
  highlight?: string;
  stack?: readonly string[];
  problem?: string;
  fix?: string;
  image?: string;
  /** Logos fit inside the frame instead of filling it. */
  imageFit?: "contain";
  links: readonly HireProjectLink[];
};

export const HIRE_PROJECTS: readonly HireProject[] = [
  {
    id: "rondo",
    tag: "Grassroots football",
    title: "Rondo",
    description:
      "A free coaching app for grassroots football: availability, training plans, line-ups, match day and fees.",
    highlight: "Live pilot with Grove United 3rds",
    image: "/images/work/rondo-home-2026-12.jpg",
    stack: ["Next.js", "Tailwind", "Supabase"],
    problem:
      "Players will not make another account just to say if they are in on Saturday.",
    fix: "No traditional accounts. A player taps their name from the WhatsApp team link and a device token in an httpOnly cookie remembers them. The coach uses a private link, and the data sits in Supabase behind checked server functions.",
    links: [
      { label: "Open Rondo", href: "https://rondo-cyan.vercel.app", external: true },
    ],
  },
  {
    id: "stout-finder",
    tag: "My own product",
    title: "Stout Finder",
    description:
      "Which stouts are on in which pub, from pints people log themselves.",
    highlight: "Live at stoutfinder.com",
    stack: ["Next.js", "TypeScript", "Supabase/PostGIS", "Leaflet"],
    problem: "What's on tap changes, so a yes from last year can't look like a yes from today.",
    fix: "Reports are only ever added, never edited. Postgres works out how fresh each one is when the page is read: on inside 90 days, probably on inside a year, then it fades. A newer no beats an older yes.",
    image: "/images/stout-finder/pub-2026-12.jpg",
    links: [
      { label: "Open Stout Finder", href: "https://stoutfinder.com", external: true },
    ],
  },
  {
    id: "shelterlink",
    tag: "MSc dissertation - Assisi Animal Sanctuary",
    title: "ShelterLink",
    description:
      "Volunteer rotas, roles and an admin dashboard for Assisi Animal Sanctuary in Belfast.",
    highlight: "Dissertation project",
    stack: ["Node.js", "Express", "MySQL", "Vanilla JS", "PicoCSS"],
    problem:
      "The sanctuary has no developer on staff, so whatever I left had to still make sense in a few years to whoever opens the folder next.",
    fix: "Plain JavaScript with no build step and PicoCSS on the front end: nothing to update, nothing to break, nothing to relearn. Auth, rate limiting and a strict content security policy are in because it holds volunteer details.",
    image: "/images/work/shelterlink-home-2026-12.jpg",
    links: [
      { label: "Open shelterlink.online", href: "https://shelterlink.online", external: true },
      { label: "GitHub", href: "https://github.com/rdavidson5637/ShelterLinkMain", external: true },
    ],
  },
  {
    id: "draft-games",
    tag: "Browser games",
    title: "Champions Draft + Rugby Draft",
    description:
      "Spin squads, draft a football XI or a rugby XV, then take it through a league or a tournament.",
    stack: ["Next.js", "TypeScript", "Squad data in JSON"],
    problem:
      "A simulated rugby match has to finish with a rugby score, not a football score times five.",
    fix: "Tries are drawn from a Poisson distribution set by the two sides' ratings (one side's backs against the other's forwards, plus home advantage). Conversions and penalties go on top, and the try margin is capped.",
    image: "/images/games/champions-draft.jpg",
    links: [
      { label: "Play Champions Draft", href: "/champions-draft", external: false },
      { label: "Play Rugby Draft", href: "/rugby-draft", external: false },
      { label: "Champions Draft on GitHub", href: "https://github.com/rdavidson5637/Champions-draft", external: true },
      { label: "Rugby Draft on GitHub", href: "https://github.com/rdavidson5637/rugby-draft", external: true },
    ],
  },
  {
    id: "draft-analyser",
    tag: "FPL Draft",
    title: "Draft Analyser",
    description:
      "An FPL Draft squad board with availability scores, projected points and a start/sit optimiser.",
    stack: ["Next.js", "Supabase/Postgres", "Pusher", "FPL API", "Claude API"],
    problem:
      "Both FPL APIs block browsers, and cron on Vercel Hobby only runs once a day.",
    fix: "Nothing in the page calls FPL. A daily cron writes into Supabase and the pages read Postgres. The live gameweek route fetches on the server, stores the snapshot and pushes it over Pusher, and the tab polls once a minute as well.",
    links: [
      { label: "Open the analyser", href: "/draft", external: false },
      { label: "GitHub", href: "https://github.com/rdavidson5637/RDevStudio", external: true },
    ],
  },
  {
    id: "pub-quiz",
    tag: "Multiplayer game",
    title: "Pub Quiz",
    description: "Host a quiz night on one screen. Everyone else joins on their phone with a code.",
    stack: ["Next.js", "Pusher", "Upstash Redis", "Claude API"],
    problem:
      "Serverless functions forget everything between requests, but a quiz night needs one game state shared across every phone.",
    fix: "Game state is saved to Redis with an in-memory cache in front of it. Every change goes out to players over Pusher, and the correct answer is stripped from each question before it is broadcast.",
    image: "/images/games/pub-quiz.jpg",
    links: [
      { label: "Play Pub Quiz", href: "/pub-quiz", external: false },
      { label: "GitHub", href: "https://github.com/rdavidson5637/RDevStudio", external: true },
    ],
  },
  {
    id: "uc-caseworker-tool",
    tag: "Personal project",
    title: "UC Caseworker tool",
    description:
      "Helps Universal Credit caseworkers with journal replies, case notes and standard letters. The caseworker reviews every output.",
    highlight: "Test build, synthetic data only",
    stack: ["Node.js", "Express", "Claude API", "GOV.UK Design System"],
    problem:
      "A model drafting replies to benefit claimants must not invent policy or rewrite legal wording.",
    fix: "Each message is classified first, so only the matching GOV.UK guidance is loaded and the model drafts from that alone. Letters are deterministic string replacement in code, and safeguarding risks raise a banner before any draft shows.",
    image: "/images/work/uc-caseworker-journal.jpg",
    links: [
      { label: "GitHub", href: "https://github.com/rdavidson5637/uc-caseworker-tool", external: true },
    ],
  },
  {
    id: "rvs",
    tag: "Client - Great Northern Mall, Belfast",
    title: "RV's Cold Brew",
    description:
      "A site for a cold brew and matcha counter: menu, hours and where to find Unit 11.",
    highlight: "Client work",
    stack: ["Next.js", "Tailwind", "Vercel"],
    image: "/images/work/rvs-coldbrew-home-2026-12.jpg",
    links: [
      { label: "Open the site", href: "https://rvscoldbrew.vercel.app", external: true },
    ],
  },
];

export const HIRE_SKILLS = {
  Languages: ["TypeScript", "JavaScript", "SQL", "Java", "Python"],
  Frontend: ["React", "Next.js (App Router)", "Tailwind"],
  "Backend and data": [
    "Node.js",
    "Express",
    "Supabase/Postgres (RLS)",
    "MySQL",
    "REST APIs",
  ],
  "Real-time and maps": ["Pusher", "Leaflet"],
  "Deploy and tools": ["Vercel", "Git/GitHub", "Cursor", "Claude API"],
  Design: ["Figma", "UX research"],
} as const;

export const ACHIEVEMENTS = [
  {
    id: "qualifications",
    title: "Read the Qualifications",
    description: "MSc and everything.",
    sectionId: "qualifications",
  },
  {
    id: "experience",
    title: "Survived the Work Experience Section",
    description: "Yes, there was a Tesco stint. It builds character.",
    sectionId: "experience",
  },
  {
    id: "full-cv",
    title: "Actually Read the Entire CV",
    description: "You are now legally obligated to consider hiring Ryan.",
    sectionId: "testimonials",
  },
  {
    id: "the-end",
    title: "You Made It To The End",
    description: "A truly historic moment.",
    sectionId: "final-cta",
  },
] as const;

export const HIRE_STRENGTHS = [
  "Good communicator",
  "Creative",
  "Problem solver",
  "Good with clients",
] as const;

export const HIRE_WEAKNESSES = [
  { text: "Makes spelling misteaks", code: "WARN_SPELL_CHECK" },
  { text: "Occasionally talks too much", code: "WARN_VERBOSITY" },
  {
    text: "Starts new projects before finishing old ones",
    code: "WARN_SCOPE_CREEP",
  },
  {
    text: "Can spend excessive time perfecting tiny details",
    code: "WARN_PERFECTIONISM",
  },
  {
    id: "cat-warning",
    code: "FELINE_DISTRACTION_DETECTED",
    description:
      "Occasionally distracted by cats. Trigger unknown. Frequency: unpredictable.",
  },
] as const;

export const HIRE_FINAL_REASONS = [
  "Built real projects",
  "Graduated with Commendation while working full time",
  "Works well with clients",
  "Solves problems",
  "Apparently dog approved",
] as const;

export const RUDI_ACHIEVEMENTS = [
  "Chief Morale Officer",
  "Professional Ball Chaser",
  "Approved All Pull Requests",
  "10/10 Good Boy Energy",
] as const;
