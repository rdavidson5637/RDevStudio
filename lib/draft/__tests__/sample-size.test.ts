import { describe, expect, it } from "vitest";
import { projectWindow, type ProjectablePlayer } from "../project-player";
import { FULL_SAMPLE_MINUTES, positionAverages, steadyRates } from "../sample-size";

function player(overrides: Partial<ProjectablePlayer>): ProjectablePlayer {
  return {
    id: 1,
    element_type: 4,
    status: "a",
    news: null,
    news_added: null,
    news_return: null,
    chance_of_playing_this_round: null,
    chance_of_playing_next_round: null,
    starts_per_90: 1,
    expected_goals_per_90: 0.4,
    expected_assists_per_90: 0.1,
    defensive_contribution_per_90: 2,
    bps: 300,
    minutes: 1300,
    ...overrides,
  };
}

const regular = player({ id: 2 });
const cameo = player({
  id: 3,
  minutes: 25,
  starts_per_90: 0,
  expected_goals_per_90: 2.6,
  expected_assists_per_90: 0.9,
  bps: 30,
});
const unused = player({ id: 4, minutes: 0, starts_per_90: 0, expected_goals_per_90: 0, bps: 0 });
const averages = positionAverages([regular, cameo, unused]);
const fixtures = [1, 2, 3].map((event) => ({ event, difficulty: 3, isHome: true }));
const points = (p: ProjectablePlayer) => projectWindow(p, fixtures, 100, averages).gw3;

describe("small samples", () => {
  it("does not rank a 25 minute cameo above a regular", () => {
    expect(points(cameo)).toBeLessThan(points(regular));
  });

  it("leaves a player with enough minutes alone", () => {
    const enough = player({ minutes: FULL_SAMPLE_MINUTES, expected_goals_per_90: 0.9 });
    expect(steadyRates(enough, averages).xG90).toBe(0.9);
    expect(steadyRates({ ...enough, minutes: 225 }, averages).xG90).toBeCloseTo(
      (0.9 + averages[4]!.xG90) / 2,
    );
  });

  it("does not turn a player who never plays into an average starter", () => {
    expect(steadyRates(unused, averages).startsPer90).toBeCloseTo(1 / 3);
  });

  it("copes with no averages and survives the JSON cache", () => {
    expect(steadyRates(cameo, {}).xG90).toBe(2.6);
    expect(JSON.parse(JSON.stringify(averages))).toEqual(averages);
  });
});
