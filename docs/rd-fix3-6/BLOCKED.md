# RD-FIX3-06: blocked items

FAIL 2 and FAIL 3 from the round-two re-review are not blocked. Both IMO calendar PDFs were fetched publicly on 2026-12-07T15:10:11Z (HTTP 200, sha256 matches the committed manifest) and an independent pypdf extract is committed and tested.

Left for Ryan (not fixable by an agent):
- Merge approval for this PR and the stack below it (Ryan, after checking the Vercel preview).
- Whether `/stars` is indexed (Ryan decides).
