# RD-FIX3-09 BLOCKED / deferred

## Ryan approvals recorded (7 Dec 2026 15:35 UK)
- Replacement marine audit `data/swim/sources/marine-audit.json` is APPROVED. The lost `/tmp/marine-audit-187.json` is no longer a blocker.
- Index `/stars` and `/swim` (done in this PR).
- Bearings for Céibh an Spidéil, Half Moon, Portnablagh and Sandycove are DEFERRED: TODO left in `lib/swim/__tests__/swim-data.test.ts`; do not invent or flip.

## Deferred (not faked)
- FAIL 2 / ADMIRALTY real response and live NI tide check: needs `ADMIRALTY_API_KEY` set by Ryan in Vercel. Do not construct a fixture. Unblocks: Ryan sets the key, then run the skipped live test / runbook in `docs/rd-fix3-04/LIVE-TIDES.md`.
- RNLI threshold sign-off and heavy-rain threshold: deferred. Keep `SWIM_THRESHOLDS.approved: false`. Unblocks: Ryan confirms against RNLI guidance.
- DAERA manual fallback acceptance when the feed is down: Ryan gate; NI water quality stays Unknown until then.

## Handled upstream (RD-FIX3-03 / rd-fix3-04c), listed for FAIL 7
- Raw geometry fixtures / clipped derivatives: state carried by `lane/rd-fix3-04c` (includes `lane/rd-fix3-03`). See `docs/rd-fix3-3/BLOCKED.md`.
- Lost original marine audit: no longer a blocker after Ryan approval above.
