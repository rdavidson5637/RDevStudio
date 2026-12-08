# RD-FIX3-04: blocked items

Round three fix for PR #72 (SWIM-DATA-02). Each line says what is missing, why, who unblocks it and how to finish it.

- **FAIL 2 (saved real ADMIRALTY response):** missing a real ADMIRALTY UK Tidal API response saved as a fixture. Why: it needs `ADMIRALTY_API_KEY`, which is not set here, and no response may be invented or hand-built. Who: Ryan. How: follow step 4 of `docs/rd-fix3-04/LIVE-TIDES.md` (check the Discovery terms allow keeping one test fixture first). The inline mocks stay and are labelled as mocks.
- **FAIL 3 (live NI next high and low tide):** not verified against the live API. Why: same key. Who: Ryan. How: steps 1 to 3 of `docs/rd-fix3-04/LIVE-TIDES.md`. The live test `lib/swim/__tests__/admiralty-live.test.ts` is skipped without the key and never runs in CI.

## Path note

The brief asks for this file at `docs/rd-fix3-4/BLOCKED.md` and for the live tides steps at `docs/rd-fix3-04/LIVE-TIDES.md`. Both paths are used as written.
