# RD-FIX3-03: blocked items

Round three fix for PR #71 (SWIM-DATA-01). Each line says what is missing, why, who can unblock it and how to finish it.

## FAIL 8: original marine audit is lost

- **What is missing:** the original `/tmp/marine-audit-187.json` that SWIM-DATA-01 was reviewed against.
- **Why:** checked on 7 December 2026 with `ls /tmp/marine-audit-187.json` and a search for `marine-audit*` under `/tmp` and `~/otis-lanes`. Not found. It was never committed, so it cannot be got back or rebuilt. Open-Meteo values change by the hour, so a new capture cannot reproduce the old observations.
- **Who unblocks it:** Ryan.
- **How to finish:** accept the replacement capture in `data/swim/sources/marine-audit.json` (187 sites, 176 with all seven fields, 11 inland lakes with none). Its note already says the original was not kept. Nothing was faked.

## FAIL 3: four sites where the polygons cannot decide the facing

The new check (`checkBearingFacesWater` in `lib/swim/seed-geometry.ts`) samples every 10 m out to 1 km along the bearing and its opposite. It needs water within 100 m ahead, land within 500 m behind, the far shore ahead further away than the land behind, and more water ahead than behind. 183 of 187 sites pass, and at every one of them the opposite bearing fails. These four fail and are listed by name in the test, so the test breaks if any other site fails or if one of these starts passing:

| Site | ID | Recorded bearing | Why it cannot be decided |
| --- | --- | --- | --- |
| Céibh an Spidéil | IEWEBWT180_0100_0100 | 156 | Pier. Land 50 m ahead (the pier itself), land 120 m behind. 99% water ahead against 11% behind, so the bearing is very likely right, but the strict rule fails. |
| Half Moon | IEEABWC090_0000_0350 | 117 | South Wall breakwater, water on both sides. No land within 500 m behind. The polygons slightly favour the opposite bearing (297): 100% water that way against 99%. Not flipped. |
| Portnablagh | IENWBWC190_0000_0300 | 284 | Harbour pier. Land at 60 m both ways. 97% water ahead against 5% behind. |
| Sandycove Beach | IEEABWC090_0000_0050 | 7 | Small cove beside the harbour wall. Land 20 m ahead, 30 m behind. 95% water ahead against 2% behind. |

- **Who unblocks it:** Ryan.
- **How to finish:** check each site on a map or in person and confirm or correct the bearing. A corrected bearing needs a recorded source (for example a dated map check) before it goes into the seed, because the seed is otherwise rebuilt only from the committed polygons. Half Moon matters most, because the polygons point the other way.

## Path note

The brief asks for this file at `docs/rd-fix3-3/BLOCKED.md` and for screenshots under `docs/rd-fix3-03/`. Both paths are used as written.
