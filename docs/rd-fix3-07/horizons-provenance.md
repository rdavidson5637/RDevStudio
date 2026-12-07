# RD-FIX3-07: Horizons fixture provenance and live re-check

This covers FAIL 1 and FAIL 2 of the RD-FIX-07 round-two re-review. Captured 7 Dec 2026.

## Which files are raw and which are derived

Raw, unmodified API output (checked by sha256 in every test and verifier run):

| File | What it is |
| --- | --- |
| `lib/stars/__fixtures__/jpl-horizons/2026-01-18-*.json` (7 files) | Raw NASA/JPL Horizons API v1.2 JSON, one per planet, Belfast, 18 Jan 2026 12:00 to 19 Jan 13:00 UT |
| `lib/stars/__fixtures__/jpl-horizons/2026-09-15-*.json` (7 files) | Same, 15 Sep 2026 |
| `lib/stars/__fixtures__/jpl-horizons/2026-12-07-*.json` (7 files) | Same, 7 Dec 2026 |
| `lib/stars/__fixtures__/jpl-ssd/approx_pos.html` | Raw NASA/JPL SSD "Approximate Positions of the Planets" page (Table 1 elements) |

Metadata and derived files (not API output):

| File | What it is |
| --- | --- |
| `lib/stars/__fixtures__/jpl-horizons/manifest.json` | Request URL, capture time (`2026-12-07T11:51:26.357Z`), bytes and sha256 for each of the 21 raw files |
| `lib/stars/__fixtures__/jpl-ssd/manifest.json` | URL, capture time, bytes, sha256, Last-Modified and ETag for `approx_pos.html` |
| `data/stars/planet-elements.json` | Orbital elements catalog used by the app, derived from `approx_pos.html`; `verify:planets` checks every value against the raw page |

The old hand-derived extract `lib/stars/__fixtures__/jpl-horizons-belfast-planets.json` was deleted in commit `6d208fa`. Nothing reads it now.

## Where the checks live

- `scripts/verify-planets.ts` (`npm run verify:planets`, runs in CI and in `npm run build`): checks sha256 and bytes of every raw file, parses each Horizons response (target, refraction on, RTS-only TVH, Belfast coordinates), recomputes rise, transit and set with `lib/stars/planets.ts`, and fails on any time error over 2.0 min, azimuth error of 1.0 deg or more, or magnitude error of 0.15 or more. Prints the max error.
- `lib/stars/__tests__/stars-05.test.ts` lines 120 to 204: the same acceptance check per date inside `npm test`, from the committed raw files only. No network.
- `scripts/check-horizons-provenance.ts` (`npm run check:horizons-provenance`, new in this PR, needs network, not run in CI): re-requests every URL in the manifest from the public Horizons API one at a time with a 1.5 s pause and compares the live response with the committed file. The only allowed difference is the `Ephemeris / API_USER <timestamp>` line Horizons stamps on each response; the `signature` object is compared by value because Horizons does not keep its key order fixed (seen live: `{"source","version"}` in the committed files, `{"version","source"}` in some fresh responses).

## Results, 7 Dec 2026

`npx tsx scripts/verify-planets.ts` (offline, committed files):

```
Verified NASA/JPL Table 1 (8 bodies, 0 mismatches) and 21 raw Horizons API v1.2 responses (69 rise/transit/set events, max diff 1.01 min / 0.39 deg / 0.062 mag) [offline fixtures].
```

`npx tsx scripts/verify-planets.ts --fetch` (every raw file replaced by a fresh live request):

```
Verified NASA/JPL Table 1 (8 bodies, 0 mismatches) and 21 raw Horizons API v1.2 responses (69 rise/transit/set events, max diff 1.01 min / 0.39 deg / 0.062 mag) [live --fetch].
```

`npx tsx scripts/check-horizons-provenance.ts` (live vs committed):

```
MATCH 2026-01-18-mercury.json sha256=2d0888635e69 live-stamp="Mon Dec  7 07:23:31 2026"
MATCH 2026-01-18-venus.json sha256=023ce539eb5a live-stamp="Mon Dec  7 07:23:33 2026"
MATCH 2026-01-18-mars.json sha256=ce9f3a699a98 live-stamp="Mon Dec  7 07:23:35 2026"
MATCH 2026-01-18-jupiter.json sha256=70adb390de8c live-stamp="Mon Dec  7 07:23:37 2026"
MATCH 2026-01-18-saturn.json sha256=df9b462e54f7 live-stamp="Mon Dec  7 07:23:38 2026"
MATCH 2026-01-18-uranus.json sha256=8080592b0065 live-stamp="Mon Dec  7 07:23:40 2026"
MATCH 2026-01-18-neptune.json sha256=5090e3558a1b live-stamp="Mon Dec  7 07:23:42 2026"
MATCH 2026-09-15-mercury.json sha256=49e95a7572e8 live-stamp="Mon Dec  7 07:23:44 2026"
MATCH 2026-09-15-venus.json sha256=efc6e71e4751 live-stamp="Mon Dec  7 07:23:46 2026"
MATCH 2026-09-15-mars.json sha256=de859fc88e8e live-stamp="Mon Dec  7 07:23:47 2026"
MATCH 2026-09-15-jupiter.json sha256=c199b924eb3a live-stamp="Mon Dec  7 07:23:49 2026"
MATCH 2026-09-15-saturn.json sha256=0408028e8313 live-stamp="Mon Dec  7 07:23:51 2026"
MATCH 2026-09-15-uranus.json sha256=600ed0f47b52 live-stamp="Mon Dec  7 07:23:53 2026"
MATCH 2026-09-15-neptune.json sha256=80e147b6f19c live-stamp="Mon Dec  7 07:23:55 2026"
MATCH 2026-12-07-mercury.json sha256=d5c9f5ec80ae live-stamp="Mon Dec  7 07:23:56 2026"
MATCH 2026-12-07-venus.json sha256=7d6019e27596 live-stamp="Mon Dec  7 07:23:58 2026"
MATCH 2026-12-07-mars.json sha256=417c3b99477c live-stamp="Mon Dec  7 07:24:00 2026"
MATCH 2026-12-07-jupiter.json sha256=9c345f44823c live-stamp="Mon Dec  7 07:24:02 2026"
MATCH 2026-12-07-saturn.json sha256=af4489993b93 live-stamp="Mon Dec  7 07:24:04 2026"
MATCH 2026-12-07-uranus.json sha256=d78e23347aa6 live-stamp="Mon Dec  7 07:24:06 2026"
MATCH 2026-12-07-neptune.json sha256=5157562c6020 live-stamp="Mon Dec  7 07:24:07 2026"

21 committed Horizons responses re-requested live (captured 2026-12-07T11:51:26.357Z); 0 failure(s).
```

`curl -s https://ssd.jpl.nasa.gov/planets/approx_pos.html | shasum -a 256` gave `9f7b30ca81cc548a879565bb3f70e6899a38ff5877cb1ff16bb04892f9c4d742`, the same as `jpl-ssd/manifest.json`.
