import type { Question } from "./types";

const MAX_HISTORY = 300;
const PROMPT_EXCLUDE_LIMIT = 40;

const globalHistory = globalThis as typeof globalThis & {
  __pubQuizQuestionHistory?: string[];
};

function getHistoryStore(): string[] {
  if (!globalHistory.__pubQuizQuestionHistory) {
    globalHistory.__pubQuizQuestionHistory = [];
  }
  return globalHistory.__pubQuizQuestionHistory;
}

export function questionFingerprint(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function isRecentlyUsed(text: string): boolean {
  const fingerprint = questionFingerprint(text);
  return getHistoryStore().includes(fingerprint);
}

export function getExcludeListForPrompt(): string[] {
  return getHistoryStore().slice(-PROMPT_EXCLUDE_LIMIT);
}

function isFallbackQuestion(question: Question): boolean {
  return question.id.startsWith("fallback_");
}

export function markQuestionsAsUsed(questions: Question[]): void {
  const store = getHistoryStore();

  for (const question of questions) {
    if (isFallbackQuestion(question)) {
      continue;
    }

    const fingerprint = questionFingerprint(question.text);
    if (!store.includes(fingerprint)) {
      store.push(fingerprint);
    }
  }

  while (store.length > MAX_HISTORY) {
    store.shift();
  }
}

export function filterUnusedQuestions(questions: Question[]): Question[] {
  return questions.filter((question) => !isRecentlyUsed(question.text));
}

/**
 * Fresh questions first, then ones already asked, so the built-in bank never
 * runs dry. A repeat question is better than a game that will not start.
 */
export function preferUnusedQuestions(questions: Question[]): Question[] {
  const unused = filterUnusedQuestions(questions);
  return [...unused, ...questions.filter((question) => !unused.includes(question))];
}
