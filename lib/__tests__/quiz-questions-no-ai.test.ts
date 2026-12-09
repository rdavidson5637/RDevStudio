import { describe, expect, it, vi } from "vitest";

const { generateQuestionsFromAI } = vi.hoisted(() => ({ generateQuestionsFromAI: vi.fn() }));

vi.mock("@/lib/quiz/ai-generator", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/quiz/ai-generator")>();
  return { ...actual, generateQuestionsFromAI };
});

import { generateQuestionsForGame } from "@/lib/quiz/questions";
import { createDefaultRound } from "@/lib/quiz/rounds";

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
});
