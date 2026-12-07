/**
 * Pure geometry used to derive each beach facing bearing from official coastline and
 * lake polygons. Shared by scripts/generate-swim-seed.ts and the seed tests, so the
 * tests recompute every bearing from the committed inputs in data/swim/sources/.
 */

export interface LatLon {
  lat: number;
  lon: number;
}

export interface GeoJsonFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type?: "Feature";
    properties?: Record<string, unknown> | null;
    geometry: {
      type: string;
      coordinates: unknown;
    } | null;
  }>;
}

export interface PolygonRecord {
  name?: string;
  outer: number[][];
  holes: number[][][];
  bbox: [number, number, number, number];
}

/** Half-size of the window kept around every beach in the committed geometry inputs. */
export const CLIP_HALF_LAT_DEG = 0.035;
export const CLIP_HALF_LON_DEG = 0.06;

/** Probe distances (metres) and weights for coastal open-water scanning. */
export const COASTAL_RADII = [
  { d: 150, w: 1.5 },
  { d: 350, w: 2.0 },
  { d: 700, w: 2.0 },
  { d: 1200, w: 1.5 },
  { d: 2000, w: 1.0 },
] as const;

/** Probe distances (metres) and weights for lake-shore scanning. */
export const LAKE_RADII = [
  { d: 50, w: 1.0 },
  { d: 120, w: 1.5 },
  { d: 250, w: 2.0 },
  { d: 500, w: 2.0 },
  { d: 900, w: 1.5 },
  { d: 1500, w: 1.0 },
] as const;

export function ringBbox(ring: number[][]): [number, number, number, number] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

export function extractPolygons(
  fc: GeoJsonFeatureCollection,
  nameKey?: string,
): PolygonRecord[] {
  const out: PolygonRecord[] = [];
  for (const f of fc.features) {
    if (!f.geometry) continue;
    const name = nameKey && f.properties ? String(f.properties[nameKey] ?? "") : undefined;
    if (f.geometry.type === "Polygon") {
      const coords = f.geometry.coordinates as number[][][];
      if (!coords[0] || coords[0].length < 3) continue;
      out.push({ name, outer: coords[0], holes: coords.slice(1), bbox: ringBbox(coords[0]) });
    } else if (f.geometry.type === "MultiPolygon") {
      for (const coords of f.geometry.coordinates as number[][][][]) {
        if (!coords[0] || coords[0].length < 3) continue;
        out.push({ name, outer: coords[0], holes: coords.slice(1), bbox: ringBbox(coords[0]) });
      }
    }
  }
  return out;
}

export function pointInRing(x: number, y: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function pointInPolys(lat: number, lon: number, polys: readonly PolygonRecord[]) {
  for (const p of polys) {
    const [minX, minY, maxX, maxY] = p.bbox;
    if (lon < minX || lon > maxX || lat < minY || lat > maxY) continue;
    if (pointInRing(lon, lat, p.outer)) {
      if (!p.holes.some((h) => pointInRing(lon, lat, h))) return p;
    }
  }
  return null;
}

export function movePoint(lat: number, lon: number, bearingDeg: number, distM: number): LatLon {
  const R = 6371000;
  const brng = (bearingDeg * Math.PI) / 180;
  const lat1 = (lat * Math.PI) / 180;
  const lon1 = (lon * Math.PI) / 180;
  const dR = distM / R;
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(dR) + Math.cos(lat1) * Math.sin(dR) * Math.cos(brng),
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(dR) * Math.cos(lat1),
      Math.cos(dR) - Math.sin(lat1) * Math.sin(lat2),
    );
  return { lat: (lat2 * 180) / Math.PI, lon: (lon2 * 180) / Math.PI };
}

function vectorToBearing(sx: number, sy: number): number | null {
  if (Math.hypot(sx, sy) < 0.01) return null;
  return Math.round(((Math.atan2(sx, sy) * 180) / Math.PI + 360) % 360) % 360;
}

/**
 * Sums unit vectors for every 5 degree ray, weighted per radius, until the ray first
 * hits land. Returns the mean open-water direction, or null when every ray is blocked.
 */
/** Land unless the point also falls inside a mapped water polygon (estuaries, harbours). */
export function isLandPoint(
  lat: number,
  lon: number,
  landPolys: readonly PolygonRecord[],
  waterPolys: readonly PolygonRecord[] = [],
): boolean {
  return pointInPolys(lat, lon, landPolys) !== null && pointInPolys(lat, lon, waterPolys) === null;
}

export function computeCoastalFacing(
  lat: number,
  lon: number,
  landPolys: readonly PolygonRecord[],
  waterPolys: readonly PolygonRecord[] = [],
): number | null {
  let sx = 0;
  let sy = 0;
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    let blocked = false;
    for (const { d, w } of COASTAL_RADII) {
      const pt = movePoint(lat, lon, deg, d);
      if (isLandPoint(pt.lat, pt.lon, landPolys, waterPolys)) {
        blocked = true;
      } else if (!blocked) {
        sx += Math.sin(rad) * w;
        sy += Math.cos(rad) * w;
      }
    }
  }
  return vectorToBearing(sx, sy);
}

/**
 * Sums unit vectors for every 5 degree ray, weighted per radius, while the ray stays
 * on the lake surface. Returns the mean lake-water direction, or null when no ray
 * reaches the lake.
 */
export function computeLakeFacing(
  lat: number,
  lon: number,
  lakePolys: readonly PolygonRecord[],
): number | null {
  let sx = 0;
  let sy = 0;
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * Math.PI) / 180;
    let entered = false;
    let left = false;
    for (const { d, w } of LAKE_RADII) {
      const pt = movePoint(lat, lon, deg, d);
      if (pointInPolys(pt.lat, pt.lon, lakePolys)) {
        if (!left) {
          entered = true;
          sx += Math.sin(rad) * w;
          sy += Math.cos(rad) * w;
        }
      } else if (entered) {
        left = true;
      }
    }
  }
  return vectorToBearing(sx, sy);
}

/**
 * Limits for checkBearingFacesWater. Each ray is sampled every STEP_M metres from
 * STEP_M out to RANGE_M.
 */
export const FACING_CHECK = {
  STEP_M: 10,
  RANGE_M: 1000,
  /** Water must be reached this close along the recorded bearing. */
  MAX_FIRST_WATER_M: 100,
  /** Land must be reached this close along the opposite bearing. */
  MAX_LAND_BEHIND_M: 500,
} as const;

export interface RayProfile {
  /** First sample that is water, in metres, or null if none within RANGE_M. */
  firstWaterM: number | null;
  /** First sample that is land, in metres, or null if none within RANGE_M. */
  firstLandM: number | null;
  /** First land sample after the ray has reached water (the far shore), or null. */
  shoreAheadM: number | null;
  /** Share of samples that are water. */
  waterFraction: number;
}

export interface FacingCheckParams {
  lat: number;
  lon: number;
  kind: "coastal" | "lake";
  landPolys: readonly PolygonRecord[];
  lakePolys: readonly PolygonRecord[];
  waterPolys: readonly PolygonRecord[];
}

function isWaterPoint(p: FacingCheckParams, lat: number, lon: number): boolean {
  return p.kind === "coastal"
    ? !isLandPoint(lat, lon, p.landPolys, p.waterPolys)
    : pointInPolys(lat, lon, p.lakePolys) !== null || pointInPolys(lat, lon, p.waterPolys) !== null;
}

export function profileRay(p: FacingCheckParams, bearing: number): RayProfile {
  let firstWaterM: number | null = null;
  let firstLandM: number | null = null;
  let shoreAheadM: number | null = null;
  let water = 0;
  let samples = 0;
  for (let d = FACING_CHECK.STEP_M; d <= FACING_CHECK.RANGE_M; d += FACING_CHECK.STEP_M) {
    const pt = movePoint(p.lat, p.lon, bearing, d);
    samples++;
    if (isWaterPoint(p, pt.lat, pt.lon)) {
      water++;
      if (firstWaterM === null) firstWaterM = d;
    } else {
      if (firstLandM === null) firstLandM = d;
      if (firstWaterM !== null && shoreAheadM === null) shoreAheadM = d;
    }
  }
  return { firstWaterM, firstLandM, shoreAheadM, waterFraction: water / samples };
}

/**
 * Shows that a bearing faces the water rather than the land. All four must hold:
 * 1. water is reached within MAX_FIRST_WATER_M along the bearing;
 * 2. land is reached within MAX_LAND_BEHIND_M along the opposite bearing;
 * 3. the far shore ahead (first land after water) is further away than the land behind,
 *    or there is no land ahead within RANGE_M;
 * 4. the bearing has a larger share of water samples than the opposite bearing.
 * Rules 2 to 4 compare the two directions, so a bearing and its opposite can never
 * both pass.
 */
export function checkBearingFacesWater(
  params: FacingCheckParams & { bearing: number },
): { ok: boolean; reason: string | null; ahead: RayProfile; behind: RayProfile } {
  const ahead = profileRay(params, params.bearing);
  const behind = profileRay(params, (params.bearing + 180) % 360);
  let reason: string | null = null;
  if (ahead.firstWaterM === null || ahead.firstWaterM > FACING_CHECK.MAX_FIRST_WATER_M) {
    reason = `no water within ${FACING_CHECK.MAX_FIRST_WATER_M} m ahead`;
  } else if (behind.firstLandM === null || behind.firstLandM > FACING_CHECK.MAX_LAND_BEHIND_M) {
    reason = `no land within ${FACING_CHECK.MAX_LAND_BEHIND_M} m behind`;
  } else if (ahead.shoreAheadM !== null && ahead.shoreAheadM <= behind.firstLandM) {
    reason = "land ahead is no further than land behind";
  } else if (ahead.waterFraction <= behind.waterFraction) {
    reason = "no more water ahead than behind";
  }
  return { ok: reason === null, reason, ahead, behind };
}

export interface ClipWindow {
  id: string;
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
}

export function windowAround(id: string, lat: number, lon: number): ClipWindow {
  return {
    id,
    minLon: lon - CLIP_HALF_LON_DEG,
    minLat: lat - CLIP_HALF_LAT_DEG,
    maxLon: lon + CLIP_HALF_LON_DEG,
    maxLat: lat + CLIP_HALF_LAT_DEG,
  };
}

/**
 * Merges overlapping windows into their bounding rectangles until none overlap, so
 * neighbouring beaches share one clipped piece instead of storing it twice. Every
 * original window stays fully inside one merged window.
 */
export function mergeWindows(windows: readonly ClipWindow[]): ClipWindow[] {
  let merged = windows.map((w) => ({ ...w }));
  let changed = true;
  while (changed) {
    changed = false;
    const next: ClipWindow[] = [];
    for (const w of merged) {
      const hit = next.find(
        (o) => !(w.maxLon < o.minLon || w.minLon > o.maxLon || w.maxLat < o.minLat || w.minLat > o.maxLat),
      );
      if (hit) {
        hit.id = `${hit.id}+${w.id}`;
        hit.minLon = Math.min(hit.minLon, w.minLon);
        hit.minLat = Math.min(hit.minLat, w.minLat);
        hit.maxLon = Math.max(hit.maxLon, w.maxLon);
        hit.maxLat = Math.max(hit.maxLat, w.maxLat);
        changed = true;
      } else {
        next.push(w);
      }
    }
    merged = next;
  }
  return merged.map((w, i) => ({ ...w, id: `w${i}` }));
}

/** Douglas-Peucker tolerance (degrees, about 3 m) applied before clipping. */
export const SIMPLIFY_TOLERANCE_DEG = 0.00003;

/** Iterative Douglas-Peucker simplification of a closed ring in lon/lat degrees. */
export function simplifyRing(ring: number[][], tolerance = SIMPLIFY_TOLERANCE_DEG): number[][] {
  if (ring.length <= 4) return ring;
  const keep = new Uint8Array(ring.length);
  keep[0] = 1;
  keep[ring.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, ring.length - 1]];
  const tol2 = tolerance * tolerance;
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    const [ax, ay] = ring[start];
    const [bx, by] = ring[end];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = -1;
    let idx = -1;
    for (let i = start + 1; i < end; i++) {
      const [px, py] = ring[i];
      let d2: number;
      if (len2 === 0) {
        d2 = (px - ax) ** 2 + (py - ay) ** 2;
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
        d2 = (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
      }
      if (d2 > maxD) {
        maxD = d2;
        idx = i;
      }
    }
    if (idx !== -1 && maxD > tol2) {
      keep[idx] = 1;
      stack.push([start, idx], [idx, end]);
    }
  }
  const out = ring.filter((_, i) => keep[i] === 1);
  return out.length >= 4 ? out : ring;
}

function round6(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

/**
 * Sutherland-Hodgman clip of one ring against an axis-aligned window. For any point
 * strictly inside the window, point-in-ring on the clipped ring gives the same answer
 * as on the original ring, which is all the bearing scan needs.
 */
export function clipRingToWindow(ring: number[][], w: ClipWindow): number[][] {
  type Edge = { inside: (p: number[]) => boolean; cut: (a: number[], b: number[]) => number[] };
  const lerpX = (a: number[], b: number[], x: number) => [
    x,
    a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]),
  ];
  const lerpY = (a: number[], b: number[], y: number) => [
    a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]),
    y,
  ];
  const edges: Edge[] = [
    { inside: (p) => p[0] >= w.minLon, cut: (a, b) => lerpX(a, b, w.minLon) },
    { inside: (p) => p[0] <= w.maxLon, cut: (a, b) => lerpX(a, b, w.maxLon) },
    { inside: (p) => p[1] >= w.minLat, cut: (a, b) => lerpY(a, b, w.minLat) },
    { inside: (p) => p[1] <= w.maxLat, cut: (a, b) => lerpY(a, b, w.maxLat) },
  ];

  let output = ring.slice();
  if (
    output.length > 1 &&
    output[0][0] === output[output.length - 1][0] &&
    output[0][1] === output[output.length - 1][1]
  ) {
    output.pop();
  }
  for (const edge of edges) {
    const input = output;
    output = [];
    if (input.length === 0) break;
    let prev = input[input.length - 1];
    for (const cur of input) {
      const curIn = edge.inside(cur);
      const prevIn = edge.inside(prev);
      if (curIn) {
        if (!prevIn) output.push(edge.cut(prev, cur));
        output.push(cur);
      } else if (prevIn) {
        output.push(edge.cut(prev, cur));
      }
      prev = cur;
    }
  }
  if (output.length < 3) return [];
  const rounded = output.map(([x, y]) => [round6(x), round6(y)]);
  rounded.push(rounded[0].slice());
  return rounded;
}

function bboxOverlaps(b: [number, number, number, number], w: ClipWindow): boolean {
  return !(b[2] < w.minLon || b[0] > w.maxLon || b[3] < w.minLat || b[1] > w.maxLat);
}

/**
 * Clips every polygon in a FeatureCollection to the union of beach windows. Each output
 * feature is one polygon piece clipped to one window, tagged with that window id.
 */
export function clipPolygonsToWindows(
  fc: GeoJsonFeatureCollection,
  windows: readonly ClipWindow[],
  keepProps: readonly string[] = [],
  tolerance = SIMPLIFY_TOLERANCE_DEG,
): GeoJsonFeatureCollection {
  const features: GeoJsonFeatureCollection["features"] = [];
  for (const f of fc.features) {
    if (!f.geometry) continue;
    const polys =
      f.geometry.type === "Polygon"
        ? [f.geometry.coordinates as number[][][]]
        : f.geometry.type === "MultiPolygon"
          ? (f.geometry.coordinates as number[][][][])
          : [];
    const props: Record<string, unknown> = {};
    for (const key of keepProps) props[key] = f.properties?.[key] ?? null;
    for (const poly of polys) {
      if (!poly[0] || poly[0].length < 3) continue;
      const bbox = ringBbox(poly[0]);
      for (const w of windows) {
        if (!bboxOverlaps(bbox, w)) continue;
        const outer = clipRingToWindow(simplifyRing(poly[0], tolerance), w);
        if (outer.length === 0) continue;
        const holes = poly
          .slice(1)
          .filter((h) => h.length >= 3 && bboxOverlaps(ringBbox(h), w))
          .map((h) => clipRingToWindow(simplifyRing(h, tolerance), w))
          .filter((h) => h.length > 0);
        features.push({
          type: "Feature",
          properties: { ...props, window: w.id },
          geometry: { type: "Polygon", coordinates: [outer, ...holes] },
        });
      }
    }
  }
  return { type: "FeatureCollection", features };
}
