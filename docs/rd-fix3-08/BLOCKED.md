# RD-FIX3-08 BLOCKED

- OM Dark Sky Park event years: published pages list weekday, day and month without a year. Years in `lib/stars/__fixtures__/om-dark-sky-events-snapshot.json` and `data/stars/om-dark-sky-events.json` are inferred inside the published window (Dec 2026 through Mar 2027) so each weekday matches the resolved ISO date (`yearInferenceNote` on the snapshot). Who unblocks: Ryan, by confirming against omdarksky.com or asking the park for dated listings. How to finish: replace inferred years with source-stated years (or a dated export) and drop the inferred label.
- Ryan gates: merge approval for this PR and for `lane/rd-fix-08` (PR #76) after Vercel preview review. Not a code blocker.
- Bearings for Ceibh an Spideil, Half Moon, Portnablagh and Sandycove: DEFERRED per Ryan 2026-12-07 15:35 UK. Leave as TODO; do not invent or flip.
- ADMIRALTY_API_KEY live-tide / real-response items: DEFERRED. Do not fake.
- RNLI thresholds: DEFERRED. Do not present as signed off.
