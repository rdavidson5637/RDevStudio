import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { positionAverages, type PositionAverages } from "./sample-size";

async function fetchPositionAverages(): Promise<PositionAverages> {
  const { data } = await supabasePublic
    .from("fpl_players")
    .select(
      "element_type, minutes, bps, starts_per_90, expected_goals_per_90, expected_assists_per_90, defensive_contribution_per_90",
    )
    .limit(1000);
  return positionAverages(data ?? []);
}

/** Position averages across the whole player pool, not just one league's squads. */
export const getPositionAverages = unstable_cache(
  fetchPositionAverages,
  ["draft-position-averages"],
  { tags: ["fpl-players"] },
);
