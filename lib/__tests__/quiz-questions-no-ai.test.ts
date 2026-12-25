import { describe, expect, it, vi } from "vitest";

const { generateQuestionsFromAI } = vi.hoisted(() => ({ generateQuestionsFromAI: vi.fn() }));

vi.mock("@/lib/quiz/ai-generator", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/quiz/ai-generator")>();
  return { ...actual, generateQuestionsFromAI };
});

import { generateQuestionsForGame } from "@/lib/quiz/questions";
import { createDefaultRound } from "@/lib/quiz/rounds";
import { QuizCategory, RoundFormat } from "@/lib/quiz/types";

// Quiz start passes useAI: false once a host is over the rate limit.
// The game must still get a full set of questions, without a Claude call.
describe("generateQuestionsForGame with useAI: false", () => {
  it("fills every round from the built-in bank and never calls Claude", async () => {
    const round = createDefaultRound(1);
    const questions = await generateQuestionsForGame([round], "test-game", { useAI: false });

    expect(generateQuestionsFromAI).not.toHaveBeenCalled();
    expect(questions.length).toBe(round.questionCount);
    expect(questions.every((q) => q.roundId === round.id)).toBe(true);
  });

  it("still fills the round when the bank has been used up by earlier games", async () => {
    const round = createDefaultRound(1);
    for (let game = 0; game < 5; game++) {
      const questions = await generateQuestionsForGame([round], `game-${game}`, { useAI: false });
      expect(questions.length).toBe(round.questionCount);
      expect(new Set(questions.map((q) => q.text)).size).toBe(questions.length);
    }
  });

  it("never leaves a category or a music round empty, game after game", async () => {
    const rounds = [
      ...Object.values(QuizCategory).map((category) => createDefaultRound(1, category)),
      { ...createDefaultRound(1, QuizCategory.MUSIC), format: RoundFormat.MUSIC },
    ];
    for (const round of rounds) {
      for (let game = 0; game < 3; game++) {
        const questions = await generateQuestionsForGame([round], `game-${game}`, { useAI: false });
        expect(questions.length, `${round.category} ${round.format}`).toBeGreaterThan(0);
      }
    }
  });
});
