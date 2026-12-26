export type NewsSignal = "trained" | "missed_training" | "doubt" | "ruled_out" | "returned" | "rested";

export type ExtractedSignal = {
  player: string;
  team: string;
  signal: NewsSignal;
  confidence: number;
  quote: string;
};

const SIGNALS: NewsSignal[] = [
  "trained",
  "missed_training",
  "doubt",
  "ruled_out",
  "returned",
  "rested",
];

function norm(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\u00f8/g, "o")
    .replace(/\u00e6/g, "ae")
    .replace(/\u00df/g, "ss")
    .replace(/\u0142/g, "l")
    .replace(/\u0111/g, "d")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function matchPlayerId(
  reportedName: string,
  teamId: number | null,
  players: { id: number; web_name: string; first_name: string; second_name: string; team_id: number }[],
): number | null {
  const needle = norm(reportedName);
  if (!needle) return null;

  const pool = teamId != null ? players.filter((p) => p.team_id === teamId) : players;
  const search = pool.length > 0 ? pool : players;

  const words = needle.split(" ");

  let best: { id: number; score: number } | null = null;
  for (const player of search) {
    const web = norm(player.web_name);
    const last = norm(player.second_name);
    const full = norm(`${player.first_name} ${player.second_name}`);
    let score = 0;
    if (needle === web || needle === full) score = 3;
    else if (needle === last && last.length > 2) score = 2;
    else if (full.includes(needle) || needle.includes(web) || needle.endsWith(` ${last}`)) score = 1;
    // A different first name is a different person: "Lauren James" is not Reece James.
    if (score === 1 && words.length > 1 && !sameFirstName(words[0], norm(player.first_name), web)) score = 0;
    if (score > 0 && (!best || score > best.score)) best = { id: player.id, score };
  }

  return best?.id ?? null;
}

function sameFirstName(reported: string, first: string, web: string): boolean {
  if (web.split(" ").includes(reported)) return true;
  return first.split(" ").some((name) => {
    if (!name) return false;
    if (name === reported) return true;
    // "M Salah", or a short form such as "Matt" for Matthew.
    return name.startsWith(reported) || (name.length > 2 && reported.startsWith(name));
  });
}

const WOMENS_STORY = /\b(women(?:'|\u2019)?s?|ladies|lionesses|wsl|uwcl|nwsl)\b|womens-football/i;

/** FPL is men's football only, so these never go to Claude. */
export function isWomensStory(title: string, description = "", link = ""): boolean {
  return WOMENS_STORY.test(`${title} ${description} ${link}`);
}

export function isNewsSignal(value: string): value is NewsSignal {
  return (SIGNALS as string[]).includes(value);
}

const AVAILABILITY_HINT =
  /\b(train(?:ed|ing)?|missed|doubt|ruled out|return(?:ed|s)?|rested|fitness|available|injur(?:y|ed)|knock|hamstring|illness|sidelined|session|not in (?:the )?squad)\b/i;

/** Cheap pre-filter so Claude only sees headlines that might be a training/fitness signal. */
export function looksLikeAvailabilityNews(title: string, description = ""): boolean {
  return AVAILABILITY_HINT.test(`${title} ${description}`);
}
