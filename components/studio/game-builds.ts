import type { BuildNotes } from "@/components/studio/case-studies";

/**
 * "How it's built" notes for the game pages. Same shape as the case studies.
 * Every line comes from the game code, the README or the commit that fixed it.
 * The games live in this repo, so the links point at their folders on main.
 */
export type GameBuild = {
  name: string;
  stack: readonly string[];
  build: BuildNotes;
};

const REPO_TREE = "https://github.com/rdavidson5637/RDevStudio/tree/main";
const REPO_BLOB = "https://github.com/rdavidson5637/RDevStudio/blob/main";

export const GAME_BUILDS = {
  "champions-draft": {
    name: "Champions Draft",
    stack: ["Next.js", "TypeScript", "Tailwind", "html-to-image"],
    build: {
      architecture: [
        "Runs in the browser inside this Next.js site. The squads ship as JSON files in the repo, so there is no database.",
        "League seasons, Champions League and World Cup runs are simulated in TypeScript from the drafted XI's team ratings.",
      ],
      problem: {
        problem: "A finished run is worth sharing from a phone, and a bare link does not show the squad.",
        fix: "The share card is captured as a PNG with html-to-image and handed to the phone's share sheet. Where that is not supported, there are save and copy-text fallbacks.",
      },
      repos: [
        {
          href: `${REPO_TREE}/components/champions-draft`,
          label: "The game's code on GitHub",
          external: true,
        },
      ],
    },
  },
  "rugby-draft": {
    name: "Rugby Draft",
    stack: ["Next.js", "TypeScript", "Tailwind", "html-to-image"],
    build: {
      architecture: [
        "Runs in the browser inside this Next.js site. Club and nation squads ship as JSON, with no database.",
        "Six Nations, World Cup and Champions Cup runs are simulated in TypeScript from the drafted XV.",
      ],
      problem: {
        problem: "Same as Champions Draft: a finished run needs to go out as a picture from a phone, not a link.",
        fix: "The card is captured as a PNG and passed to the share sheet, with save and copy-text fallbacks where sharing files is not supported.",
      },
      repos: [
        {
          href: `${REPO_TREE}/components/rugby-draft`,
          label: "The game's code on GitHub",
          external: true,
        },
      ],
    },
  },
  "pub-quiz": {
    name: "Pub Quiz",
    stack: ["Next.js", "Pusher", "Upstash Redis", "Claude API"],
    build: {
      architecture: [
        "Each game is one Pusher channel named after the game, so every phone in the room gets the same question at the same moment.",
        "The server holds the game state. Question rounds can be generated with the Claude API.",
      ],
      problem: {
        problem: "With only an in-memory map, a game lives in one server process and nowhere else.",
        fix: "When Redis is configured, the server also writes each game to Upstash with a four-hour expiry, and reads it back when memory misses.",
      },
      repos: [
        {
          href: `${REPO_TREE}/lib/quiz`,
          label: "The quiz code on GitHub",
          external: true,
        },
      ],
    },
  },
  "longest-word": {
    name: "Longest Word",
    stack: ["Next.js", "TypeScript", "Free Dictionary API"],
    build: {
      architecture: [
        "The sixteen letters are built in the browser from a seed made from the date.",
        "Words are checked against dictionaryapi.dev. Your finds are kept in local storage on the device.",
      ],
      problem: {
        problem: "Everyone should get the same grid each day, without a server or a database handing it out.",
        fix: "A small seeded random number generator keyed on the date, so every browser on the same day builds the same grid.",
      },
      repos: [
        {
          href: `${REPO_BLOB}/components/games/LongestWord.tsx`,
          label: "The game's code on GitHub",
          external: true,
        },
      ],
    },
  },
  "draft-analyser": {
    name: "Draft Analyser",
    stack: ["Next.js", "Supabase", "Pusher", "Claude API", "Vercel Cron"],
    build: {
      architecture: [
        "Two daily Vercel crons: one pulls the FPL Draft API into Supabase at 06:00 UTC, the other has Claude read BBC and Guardian RSS at 07:00 UTC.",
        "Pages read Supabase with the anon key, and row level security on the FPL tables is select-only. Pusher pushes live points to the board.",
      ],
      problem: {
        problem:
          "The overview showed an empty league after the data had already synced. Next.js's fetch wrapper drops the Content-Range header that supabase-js reads counts from.",
        fix: "The check now asks for a single row instead of a count. If a row comes back, the league has synced.",
      },
      repos: [
        {
          href: `${REPO_TREE}/lib/draft`,
          label: "The analyser code on GitHub",
          external: true,
        },
      ],
    },
  },
} as const satisfies Record<string, GameBuild>;

export type GameBuildSlug = keyof typeof GAME_BUILDS;
