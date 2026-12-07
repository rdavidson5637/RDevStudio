# Live NI tides: steps for Ryan (RD-FIX3-04)

Northern Ireland tide times come from the ADMIRALTY UK Tidal API (Discovery tier). Nothing here can be checked until `ADMIRALTY_API_KEY` exists. Until then the NI tide rows on `/swim/[slug]` say they are waiting on the key, and the tide tests use inline mocks that are labelled as mocks, not saved real responses.

Run these from the repo root on your own machine. Do not paste the key into a file in the repo, and do not commit it.

## 1. Set the key for this shell only

```sh
read -rs ADMIRALTY_API_KEY && export ADMIRALTY_API_KEY
```

This reads the key without echoing it. It is gone when the shell closes.

## 2. Run the live test

```sh
npx vitest run lib/swim/__tests__/admiralty-live.test.ts
```

It is skipped when the key is missing and always skipped in CI (`CI` set). With the key, it calls the live API for Portrush (Curran Strand) and checks that the next high and the next low tide are both real, in the future, within 14 hours, and marked not cacheable. It prints one line like this:

```
Live NI tides for Portrush Curran Strand at station <STATION NAME> (ID <STATION_ID>): next high <ISO time>, next low <ISO time>
```

Note the station name, the station ID and both times. The times are ISO strings in UTC. EasyTide shows local time, so add an hour during British Summer Time when you compare.

## 3. Confirm the times against EasyTide

Open ADMIRALTY EasyTide (https://easytide.admiralty.co.uk/), search for the station name the test printed, and check the next high and next low tide match the printed times.

## 4. Save one real response as the fixture (optional)

The Discovery tier does not allow caching tide data. Before committing a saved response, check the ADMIRALTY terms allow keeping one response as a test fixture. If they do not, skip this step and say so on the PR.

If they do, use the station ID the live test printed in step 2 in place of `<STATION_ID>`:

```sh
curl -sf -H "Ocp-Apim-Subscription-Key: $ADMIRALTY_API_KEY" \
  "https://admiraltyapi.azure-api.net/uktidalapi/api/V1/Stations/<STATION_ID>/TidalEvents?duration=7" \
  -o lib/swim/__fixtures__/admiralty-tidal-events-<STATION_ID>.json
```

Check the saved file holds no key or account detail, then swap the inline mocks in `lib/swim/__tests__/swim-tides-and-daera.test.ts` (the block marked "These are NOT saved real API fixtures") for that file, and record the capture date beside it.

## 5. Put the key in Vercel

Add `ADMIRALTY_API_KEY` in the Vercel project settings (Preview and Production). That is your call; no agent touches Vercel env vars. A new env var only reaches deployments built after it is added, so redeploy the preview (or push a commit to the branch) once it is saved.

## 6. Check the Vercel preview

Only do this after step 5 and the redeploy. Run the live test from step 2 again so the times are current, then load the new preview at `/swim/portrush-curran-strand` and check "Next high tide" and "Next low tide" show the same two times (the page shows them in UTC, like the test) and that the station line under them names the same station. If the rows still say they are waiting on the key, the preview was built before the key was added: redeploy and check again.
