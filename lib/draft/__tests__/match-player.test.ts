import { describe, expect, it } from "vitest";
import { isWomensStory, looksLikeAvailabilityNews, matchPlayerId } from "../news/match";

const PLAYERS = [
  { id: 1, web_name: "Saka", first_name: "Bukayo", second_name: "Saka", team_id: 1 },
  { id: 2, web_name: "Ødegaard", first_name: "Martin", second_name: "Ødegaard", team_id: 1 },
  { id: 3, web_name: "Salah", first_name: "Mohamed", second_name: "Salah", team_id: 11 },
];

describe("matchPlayerId", () => {
  it("matches web name and full name on the same club", () => {
    expect(matchPlayerId("Saka", 1, PLAYERS)).toBe(1);
    expect(matchPlayerId("Bukayo Saka", 1, PLAYERS)).toBe(1);
    expect(matchPlayerId("Odegaard", 1, PLAYERS)).toBe(2);
  });

  it("stays inside the named club and does not steal a rival surname", () => {
    expect(matchPlayerId("Salah", 11, PLAYERS)).toBe(3);
    expect(matchPlayerId("Salah", 1, PLAYERS)).toBeNull();
  });

  it("does not give Lauren James's news to Reece James", () => {
    const chelsea = [
      { id: 4, web_name: "James", first_name: "Reece", second_name: "James", team_id: 6 },
      { id: 5, web_name: "João Pedro", first_name: "João Pedro", second_name: "Junqueira de Jesus", team_id: 6 },
      { id: 6, web_name: "O'Riley", first_name: "Matthew", second_name: "O'Riley", team_id: 6 },
    ];
    expect(matchPlayerId("Lauren James", 6, chelsea)).toBeNull();
    expect(matchPlayerId("Reece James", 6, chelsea)).toBe(4);
    expect(matchPlayerId("R. James", 6, chelsea)).toBe(4);
    expect(matchPlayerId("James", 6, chelsea)).toBe(4);
    expect(matchPlayerId("Joao Pedro", 6, chelsea)).toBe(5);
    expect(matchPlayerId("Matt O'Riley", 6, chelsea)).toBe(6);
  });

  it("returns null when nothing is close", () => {
    expect(matchPlayerId("a random striker", 1, PLAYERS)).toBeNull();
  });
});

describe("isWomensStory", () => {
  it("drops women's football before it reaches Claude", () => {
    expect(isWomensStory("Lauren James ruled out for Chelsea Women")).toBe(true);
    expect(isWomensStory("James doubt for Chelsea", "The Blues host Arsenal in the WSL on Sunday.")).toBe(true);
    expect(isWomensStory("James returns", "", "https://www.theguardian.com/football/womens-football/x")).toBe(true);
  });

  it("keeps men's stories", () => {
    expect(isWomensStory("Reece James misses Chelsea training")).toBe(false);
  });
});

describe("looksLikeAvailabilityNews", () => {
  it("keeps training and injury headlines", () => {
    expect(looksLikeAvailabilityNews("Saka misses Arsenal training")).toBe(true);
    expect(looksLikeAvailabilityNews("Hamstring injury rules Salah out")).toBe(true);
  });

  it("drops transfer rumours", () => {
    expect(looksLikeAvailabilityNews("Arsenal agree club-record deal for striker")).toBe(false);
  });
});
