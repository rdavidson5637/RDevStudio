# RD-QA-02: Full QA Pass Report (Post-Step 0)

- **Date:** 2026-12-04
- **Base commit on `origin/main`:** `a09cdda` (PR #53 landing #43-#50 + #52, on top of #51 carousel)
- **Branch:** `lane/rd-qa-02`
- **Method:** Playwright headless Chrome against local production build (`npm run build && npx next start`), testing all 57 static/index routes at Phone (`375x812`), Tablet (`768x1024`), and Desktop (`1280x800`), plus link checks, redirects, `sitemap.xml`, `robots.txt`, and Step 0 interactive feature checks.

## 1. Step 0 Feature Verification

| Check | Result | Details |
| --- | --- | --- |
| Selected Work carousel (#51) | Pass | 5 slides in RD-WORK-01 order (`RV's Cold Brew`, `Rondo`, `ShelterLink`, `Crosskennan Lane Animal Sanctuary`, `Assisi site and brand`). Prev/Next buttons, numbered slide buttons, and ArrowRight key verified. Fixed WCAG 2.5.3 label-in-name on numbered buttons. |
| Tab-title swap (#52) | Pass | Mounted in `app/(site)/layout.tsx`. On `visibilityState = hidden` -> `"Come back, the kettle's on"`; on return -> `"Welcome back"`; after 2.5s -> restored original title. |
| `/hire` rewrite & contrast (#43, #49) | Pass | `noindex, nofollow` active. Rondo, Stout Finder, MSc Commendation, NICS experience, and CV-on-request CTA present. `/hire?rudi` opens Rudi modal. Zero contrast or tap-target fails. |
| Hero & trust updates (#44, #45) | Pass | Hero leads with NI businesses and charities + Rondo featured card. `HOME_FAQ` + response time (`I reply within one working day.`) present. |
| Business phone (#50) | Pass | `tel:+447519640420` (`0751 964 0420`) linked on 54 routes (site chrome, home contact, `/contact`). |
| WhatsApp link target | **Flagged for Ryan** | `WHATSAPP_URL` (`lib/constants.ts:16`, rendered on 54 routes via `STUDIO_WHATSAPP_URL`) currently points to a **non-business UK mobile number** (not `0751 964 0420`). Personal number is intentionally omitted everywhere. Left untouched until Ryan confirms WhatsApp Business is live on `0751 964 0420`. |
| Sitemap & robots (#46) | Pass | `/robots.txt` returns `200` (`Allow: /`, points to `https://www.rdevstudio.co.uk/sitemap.xml`). `/sitemap.xml` returns `200` with 43 URLs, 0 broken, 0 `noindex` pages included (`/hire` and non-indexed utility tools excluded). |
| Internal links & redirects | Pass | 119 internal links (including `#anchor` targets) verified with 0 broken. All 7 checked redirects (`/stout-finder`, `/projects`, `/coming-soon`, `/hire/rudi`, `/bored`, `/work/paintball-wales`, `/work/carrick-plumbing`) return `308` to expected targets. |
| External links | Pass (note) | All external links returned `200` except LinkedIn (`999`, standard automated-fetch challenge). |
| Studio copy scan | Pass | 0 em dashes, 0 banned words, 0 prices (`£\d`) across all 18 studio routes. |

## 2. Status-Label Agreement

All five Selected Work projects now read `study.status` directly from `CASE_STUDIES` via `HOME_CASE_SLUGS` (stale per-slide override array removed from `app/(site)/page.tsx` in this PR).

| Project | Homepage Hero / Carousel | `/work` index | `/work/[slug]` | Match |
| --- | --- | --- | --- | --- |
| RV's Cold Brew | Live site - nearly finished | Live site - nearly finished | Live site - nearly finished | Yes |
| Rondo | Live pilot - Grove Utd 3rds (also Hero) | Live pilot - Grove Utd 3rds | Live pilot - Grove Utd 3rds | Yes |
| ShelterLink | Built - with Assisi for review | Built - with Assisi for review | Built - with Assisi for review | Yes |
| Crosskennan Lane Animal Sanctuary | Preview - in review | Preview - in review | Preview - in review | Yes |
| Assisi site and brand | Built - awaiting sign-off | Built - awaiting sign-off | Built - awaiting sign-off | Yes |

Note: `lib/content/products.ts` still contains an unused legacy `clientWork` array with older status wording (`Ready for live use`, `Preview online`, `Live pilot`). It is not rendered on any route.

## 3. Small Gaps Fixed in This PR

1. **`app/(site)/page.tsx`**: Removed the redundant `SELECTED_WORK` manual `statusLabel` override array and switched to `HOME_CASE_SLUGS` + `study.status` directly from `CASE_STUDIES` so homepage carousel, `/work`, and `/work/[slug]` cannot drift.
2. **`components/studio/WorkCarousel.tsx`**: Fixed 5 WCAG 2.5.3 `label-content-name-mismatch` violations on the numbered slide buttons (`1`-`5`) by removing the overriding `aria-label` so the accessible name comes from `{slideIndex + 1}<span className="sr-only">: {item.study.name}</span>`.
3. **Tool back-link tap targets (22 routes)**: Added `inline-flex min-h-11 items-center` to the back-to-index links (previously `17px` tall) in:
   - `components/toolkit-audit/ToolkitToolHeader.tsx` (14 `/toolkit/*` routes)
   - `components/business-toolkit/ToolPlaceholder.tsx`
   - `components/interactive-tools/InteractiveToolHeader.tsx` (8 `/interactive/*` routes)
   - `components/interactive-tools/InteractiveToolPlaceholder.tsx`

## 4. Follow-Up Task Proposals (Not Changed in This PR)

1. **WhatsApp target decision (Ryan)**: Confirm whether WhatsApp Business is active on `0751 964 0420` and update `WHATSAPP_URL` in `lib/constants.ts` accordingly.
2. **Protected live games accessibility pass (out of scope per `.cursor/rules/rdev-polish.mdc`)**:
   - `/champions-draft`: `<h1>` unmounts when hero logo loads (`h1 count = 0`); 3 header/action controls under 44px (`36px` back link, `40px` How to Play / Report bug); 8 muted text elements below AA contrast (`1.77:1`-`3.83:1`).
   - `/rugby-draft`: Same 3 controls under 44px (`36px`/`40px`) and 8 muted text elements below AA contrast (`1.77:1`-`3.83:1`); `<h1>` also unmounts on logo load.
   - `/pub-quiz`: Top nav links `RDev Studio` and `Pub Quiz` are `21px` tall.
   - `/games/longest-word`: `Submit` button contrast (`rgb(0,0,0)` on `rgb(30,92,58)` = `2.65:1`).
3. **Protected `/draft` accessibility pass (out of scope per `.cursor/rules/rdev-polish.mdc`)**:
   - `/draft` and all 5 sub-routes: Active tab in `DraftSubNav` renders coral text on dark green (`3.07:1` < `4.5:1`); empty sync state jumps `h1` -> `h3` (`Waiting for first sync`).
4. **Non-studio utility tool input sizing (optional polish task)**:
   - Text/color inputs at `39px`-`40px` height and native `16px` range/checkbox inputs on `/toolkit/invoice-generator`, `/interactive/quiz-builder`, `/toolkit/colour-palette-generator`, `/toolkit/gradient-generator`, `/interactive/bingo-card-generator`, `/toolkit/review-response-generator`, and `/toolkit/robots-txt-generator`.

## 5. Per-Route, Per-Width QA Matrix (Post-Fix)

Widths tested: **375px** (phone), **768px** (tablet), **1280px** (desktop).
Note on console errors: local `next start` outside Vercel returns `404` for `/_vercel/insights/script.js`; zero application console errors or uncaught page errors occurred on any route.
Note on links: 119/119 internal links verified (`0` broken).

| Route | Widths | HTTP | Console / Page Errors | Overflow | Contrast | Tap Targets (<44px) | Headings / A11y | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Fixed carousel label-in-name + unified status source |
| `/work` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/work/rvs-cold-brew` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/work/rondo` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/work/shelterlink` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/work/crosskennan` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/work/assisi` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/work/stout-finder` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/work/concept-builds` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/work/uc-caseworker-tool` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/services` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/services/businesses` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/services/charities` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/about` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/contact` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/privacy` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/hire` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | noindex, nofollow (awaiting Ryan) |
| `/lab` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/games` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/games/longest-word` | 375 / 768 / 1280 | 200 | 0 | 0px | 1 fail(s) | Pass | Pass | Protected route (follow-up task) |
| `/champions-draft` | 375 / 768 / 1280 | 200 | 0 | 0px | 8 fail(s) | 3 under 44px | h1=0 | Protected route (follow-up task) |
| `/rugby-draft` | 375 / 768 / 1280 | 200 | 0 | 0px | 8 fail(s) | 3 under 44px | Pass | Protected route (follow-up task) |
| `/pub-quiz` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | 2 under 44px | Pass | Protected route (follow-up task) |
| `/interactive` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/interactive/countdown` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/interactive/countdown-game` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/interactive/tier-list-builder` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/interactive/bracket-builder` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/interactive/tournament-builder` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/interactive/random-wheel` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/interactive/quiz-builder` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | 4 under 44px | Pass | Utility inputs (input 511x39, input 511x39) |
| `/interactive/bingo-card-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | 1 under 44px | Pass | Utility inputs (input 470x16) |
| `/toolkit` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/toolkit/website-grader` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/ai-landing-page-auditor` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/seo-checker` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/accessibility-checker` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/google-business-profile-audit` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/qr-code-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/invoice-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | 10 under 44px | Pass | Utility inputs (input 227x39, input 227x39) |
| `/toolkit/review-response-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | 1 under 44px | Pass | Utility inputs (input 470x16) |
| `/toolkit/business-name-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/logo-roast` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/sitemap-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/robots-txt-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | 1 under 44px | Pass | Utility inputs (input 16x16) |
| `/toolkit/favicon-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Back link fixed to 44px |
| `/toolkit/colour-palette-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | 1 under 44px | Pass | Utility inputs (input 128x39) |
| `/toolkit/gradient-generator` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | 3 under 44px | Pass | Utility inputs (input 56x40, input 56x40) |
| `/draft` | 375 / 768 / 1280 | 200 | 0 | 0px | 1 fail(s) | Pass | h1->h3 (Waiting for first sync) | Protected route (follow-up task) |
| `/draft/squad` | 375 / 768 / 1280 | 200 | 0 | 0px | 1 fail(s) | Pass | h1->h3 (Waiting for first sync) | Protected route (follow-up task) |
| `/draft/waivers` | 375 / 768 / 1280 | 200 | 0 | 0px | 1 fail(s) | Pass | h1->h3 (Waiting for first sync) | Protected route (follow-up task) |
| `/draft/league` | 375 / 768 / 1280 | 200 | 0 | 0px | 1 fail(s) | Pass | h1->h3 (Waiting for first sync) | Protected route (follow-up task) |
| `/draft/live` | 375 / 768 / 1280 | 200 | 0 | 0px | 1 fail(s) | Pass | h1->h3 (Waiting for first sync) | Protected route (follow-up task) |
| `/draft/how-it-works` | 375 / 768 / 1280 | 200 | 0 | 0px | 1 fail(s) | Pass | Pass | Protected route (follow-up task) |
| `/wardrobe-ai` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/gig-radar` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |
| `/guitar-lab` | 375 / 768 / 1280 | 200 | 0 | 0px | Pass | Pass | Pass | Clean |

## 6. Verification Screenshots

- Home: `docs/rd-qa-02/home-375.png`, `docs/rd-qa-02/home-768.png`, `docs/rd-qa-02/home-1280.png`
- Home Selected Work carousel: `docs/rd-qa-02/home-carousel-375.png`, `docs/rd-qa-02/home-carousel-768.png`, `docs/rd-qa-02/home-carousel-1280.png`
- Work index: `docs/rd-qa-02/work-375.png`, `docs/rd-qa-02/work-768.png`, `docs/rd-qa-02/work-1280.png`
- Hire: `docs/rd-qa-02/hire-375.png`, `docs/rd-qa-02/hire-768.png`, `docs/rd-qa-02/hire-1280.png`
- Business Toolkit back-link fix: `docs/rd-qa-02/toolkit-grader-375.png`, `docs/rd-qa-02/toolkit-grader-768.png`, `docs/rd-qa-02/toolkit-grader-1280.png`
