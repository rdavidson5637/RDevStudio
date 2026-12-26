import { describe, expect, it, vi } from "vitest";

const rows = {
  teams: [
    { id: 1, name: "Arsenal", short_name: "ARS" },
    { id: 2, name: "Chelsea", short_name: "CHE" },
  ],
  fixtures: [
    { event: 11, kickoff_time: null, team_h: 2, team_a: 1, team_h_difficulty: 4, team_a_difficulty: 3 },
    { event: 10, kickoff_time: "2026-12-26T15:00:00Z", team_h: 1, team_a: 2, team_h_difficulty: 3, team_a_difficulty: 5 },
  ],
};

// Behaves like Next's data cache on a hit: whatever was stored comes back through JSON.
vi.mock("next/cache", () => ({
  unstable_cache:
    (fn: (...args: unknown[]) => Promise<unknown>) =>
    async (...args: unknown[]) =>
      JSON.parse(JSON.stringify(await fn(...args))),
}));

vi.mock("@/lib/supabase/public", () => ({
  supabasePublic: {
    from: (table: string) => ({
      select: () =>
        table === "fpl_teams"
          ? Promise.resolve({ data: rows.teams })
          : { gte: () => ({ lt: () => Promise.resolve({ data: rows.fixtures }) }) },
    }),
  },
}));

describe("getTeamsAndFixtures", () => {
  it("still returns working Maps after the cached value goes through JSON", async () => {
    const { getTeamsAndFixtures } = await import("../fixtures");
    const { teamById, byTeam } = await getTeamsAndFixtures(10, 6);

    expect(teamById.get(1)?.short_name).toBe("ARS");
    expect(byTeam.get(1)).toEqual([
      { event: 10, opponent: "CHE", opponentId: 2, isHome: true, difficulty: 3, kickoff: "2026-12-26T15:00:00Z" },
      { event: 11, opponent: "CHE", opponentId: 2, isHome: false, difficulty: 3, kickoff: null },
    ]);
  });
});
