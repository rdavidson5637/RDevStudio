/**
 * Live ADMIRALTY UK Tidal API check for Northern Ireland (RD-FIX3-04, FAILs 2 and 3).
 *
 * Skipped unless ADMIRALTY_API_KEY is set, and always skipped in CI. It makes real network
 * calls, so it only runs when Ryan runs it by hand. Steps: docs/rd-fix3-04/LIVE-TIDES.md.
 * It never writes the response anywhere and never prints the key.
 */
import { describe, expect, it } from "vitest";
import { getBeachById } from "@/lib/swim/beaches";
import { fetchAdmiraltyTidesForBeach } from "@/lib/swim/tides-admiralty";

const hasKey = Boolean(process.env.ADMIRALTY_API_KEY?.trim());
const inCi = Boolean(process.env.CI);

describe.skipIf(!hasKey || inCi)(
  "LIVE: ADMIRALTY next high and low tide for an NI beach (needs ADMIRALTY_API_KEY, never in CI)",
  () => {
    it("returns a real next high and next low tide for Portrush (Curran Strand)", async () => {
      const beach = getBeachById("daera-portrush-curran-strand");
      expect(beach).toBeDefined();
      const now = new Date();
      const snap = await fetchAdmiraltyTidesForBeach(beach!, { now });

      expect(snap.status).not.toBe("unconfigured");
      expect(snap.available).toBe(true);
      expect(snap.provider).toBe("admiralty-discovery");
      expect(snap.cacheable).toBe(false);
      expect(snap.stationName).toBeTruthy();

      for (const event of [snap.nextHigh, snap.nextLow]) {
        expect(event).not.toBeNull();
        const ms = Date.parse(event!.timeIso);
        expect(Number.isNaN(ms)).toBe(false);
        expect(ms).toBeGreaterThan(now.getTime());
        // Semi-diurnal tides: the next high and low are both within about 13 hours.
        expect(ms - now.getTime()).toBeLessThan(14 * 60 * 60 * 1000);
      }
      expect(snap.nextHigh!.type).toBe("HIGH");
      expect(snap.nextLow!.type).toBe("LOW");

      expect(snap.stationId).toBeTruthy();

      // Printed so Ryan can compare against the official ADMIRALTY EasyTide page and, if he
      // saves a fixture, use the station ID (docs/rd-fix3-04/LIVE-TIDES.md step 4).
      console.info(
        `Live NI tides for ${beach!.name} at station ${snap.stationName} (ID ${snap.stationId}): ` +
          `next high ${snap.nextHigh!.timeIso}, next low ${snap.nextLow!.timeIso}`,
      );
    }, 30000);
  },
);
