import type { Position } from "./projection";

/**
 * A few good minutes give huge per-90 numbers. Below FULL_SAMPLE_MINUTES a player's
 * rates are blended with the average for their position, more so the less they've played.
 * Both numbers are starting points, not tuned against past weeks yet.
 */
export const FULL_SAMPLE_MINUTES = 450;
/** Under this many minutes, the waiver list marks the player "small sample". */
export const SMALL_SAMPLE_MINUTES = 180;

export type PlayerRates = {
  startsPer90: number;
  xG90: number;
  xA90: number;
  defconPer90: number;
  bpsPer90: number;
};

export type PositionAverages = Partial<Record<Position, PlayerRates>>;

type RatedPlayer = {
  element_type: number;
  minutes: number | null;
  bps: number | null;
  starts_per_90: number | string | null;
  expected_goals_per_90: number | string | null;
  expected_assists_per_90: number | string | null;
  defensive_contribution_per_90: number | string | null;
};

function num(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function rawRates(player: RatedPlayer): PlayerRates {
  const minutes = num(player.minutes);
  return {
    // A sub who came on once can read as several starts per 90, so cap it at one.
    startsPer90: Math.min(1, Math.max(0, num(player.starts_per_90))),
    xG90: num(player.expected_goals_per_90),
    xA90: num(player.expected_assists_per_90),
    defconPer90: num(player.defensive_contribution_per_90),
    bpsPer90: minutes > 0 ? (num(player.bps) / minutes) * 90 : 0,
  };
}

const PER_90 = ["xG90", "xA90", "defconPer90", "bpsPer90"] as const;

/**
 * Average rates for each position. The per-90 rates are weighted by minutes, so one cameo
 * can't move them. The start rate is a plain average that counts players who never play,
 * so a fringe player is pulled towards a squad player, not a regular starter.
 */
export function positionAverages(players: readonly RatedPlayer[]): PositionAverages {
  const out: PositionAverages = {};
  for (const position of [1, 2, 3, 4] as const) {
    const group = players.filter((p) => p.element_type === position);
    const minutes = group.reduce((sum, p) => sum + num(p.minutes), 0);
    if (minutes === 0) continue;
    const average: PlayerRates = { startsPer90: 0, xG90: 0, xA90: 0, defconPer90: 0, bpsPer90: 0 };
    for (const player of group) {
      const rates = rawRates(player);
      average.startsPer90 += rates.startsPer90 / group.length;
      for (const key of PER_90) average[key] += (rates[key] * num(player.minutes)) / minutes;
    }
    out[position] = average;
  }
  return out;
}

/** A player's rates, blended with the position average until they've played enough. */
export function steadyRates(player: RatedPlayer, averages: PositionAverages): PlayerRates {
  const own = rawRates(player);
  const average = averages[player.element_type as Position];
  const weight = Math.min(1, num(player.minutes) / FULL_SAMPLE_MINUTES);
  if (!average || weight === 1) return own;
  const blend = (key: keyof PlayerRates) => weight * own[key] + (1 - weight) * average[key];
  return {
    startsPer90: blend("startsPer90"),
    xG90: blend("xG90"),
    xA90: blend("xA90"),
    defconPer90: blend("defconPer90"),
    bpsPer90: blend("bpsPer90"),
  };
}
