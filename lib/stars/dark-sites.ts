import type { DarkSite, DarkSiteWithDistance, StarLocation } from "./types";

export const OM_DARK_SKY_PARK: DarkSite = {
  id: "om-dark-sky-park",
  name: "OM Dark Sky Park",
  region: "Davagh Forest, Co. Tyrone",
  lat: 54.71022,
  lon: -6.87889,
  note: "Accredited dark sky park in the Sperrins, well away from town and city glare.",
  timeZone: "Europe/London",
};

export const DARK_SITES: readonly DarkSite[] = [OM_DARK_SKY_PARK];

export const DEFAULT_LOCATION: StarLocation = {
  name: "Belfast",
  region: "Northern Ireland, United Kingdom",
  lat: 54.5973,
  lon: -5.9301,
  lightPollution: "city",
  timeZone: "Europe/London",
};

export const QUICK_LOCATIONS: readonly StarLocation[] = [
  DEFAULT_LOCATION,
  {
    name: "Carrickfergus",
    region: "Northern Ireland, United Kingdom",
    lat: 54.7158,
    lon: -5.8058,
    lightPollution: "town",
    timeZone: "Europe/London",
  },
  {
    name: OM_DARK_SKY_PARK.name,
    region: OM_DARK_SKY_PARK.region,
    lat: OM_DARK_SKY_PARK.lat,
    lon: OM_DARK_SKY_PARK.lon,
    lightPollution: "dark_site",
    timeZone: OM_DARK_SKY_PARK.timeZone,
  },
];

const EARTH_RADIUS_KM = 6371;
const KM_TO_MILES = 0.621371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function getDarkSitesWithDistance(lat: number, lon: number): DarkSiteWithDistance[] {
  return DARK_SITES.map((site) => {
    const distanceKm = haversineKm(lat, lon, site.lat, site.lon);
    return {
      ...site,
      distanceKm,
      distanceMiles: distanceKm * KM_TO_MILES,
    };
  });
}
