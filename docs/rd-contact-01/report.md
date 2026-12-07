# RD-CONTACT-01: Work Section Polish and Contact Form Verification Report

- **Date:** 2026-12-04
- **Branch:** `lane/rd-work-contact` (stacked on `lane/rd-seo-follow-up`, PR #56)
- **Prerequisite check:** PR #48 (`RD-WORK-01`) landed on `origin/main` via PR #53 (`a09cdda`).

## 1. Work Links Verified by HTTP Request

### Internal work and contact routes (local production build via `next start`)

| Route | HTTP Status | Result |
| --- | --- | --- |
| `/` | 200 | Pass |
| `/work` | 200 | Pass |
| `/work/rvs-cold-brew` | 200 | Pass |
| `/work/rondo` | 200 | Pass |
| `/work/shelterlink` | 200 | Pass |
| `/work/crosskennan` | 200 | Pass |
| `/work/assisi` | 200 | Pass |
| `/work/stout-finder` | 200 | Pass |
| `/work/concept-builds` | 200 | Pass |
| `/work/uc-caseworker-tool` | 200 | Pass |
| `/services/charities` | 200 | Pass |
| `/contact` | 200 | Pass |
| `/contact?topic=New%20website` | 200 | Pass |
| `/contact?topic=Charity%20or%20rescue` | 200 | Pass |

### External work links (checked by live HTTP GET)

| URL | HTTP Status | Result |
| --- | --- | --- |
| `https://rvscoldbrew.vercel.app` | 200 | Pass |
| `https://rondo-cyan.vercel.app` | 200 | Pass |
| `https://shelterlink.online` | 200 | Pass |
| `https://crosskennan.vercel.app` | 200 | Pass |
| `https://stoutfinder.com` | 200 | Pass |
| `https://carrick-plumbing-co.vercel.app/` | 200 | Pass |
| `https://the-anchor-restaurant.vercel.app/` | 200 | Pass |
| `https://harbour-hair-studio11.vercel.app/` | 200 | Pass |

## 2. Status-Label Agreement (Single Source of Truth)

`RD-QA-02` removed the three manual `statusLabel` overrides in `app/(site)/page.tsx` once #48 landed on `main`. This PR also removes the obsolete `WorkCarouselItem.statusLabel` wrapper from `components/studio/WorkCarousel.tsx` so the carousel reads `CaseStudy.status` directly alongside `/work`, `/work/[slug]`, and `/services/charities`.

| Order | Project | Carousel & Hero | `/work` | `/work/[slug]` | Case Study Link |
| --- | --- | --- | --- | --- | --- |
| 1 | RV's Cold Brew | `Live site - nearly finished` | `Live site - nearly finished` | `Live site - nearly finished` | `/work/rvs-cold-brew` |
| 2 | Rondo | `Live pilot - Grove Utd 3rds` | `Live pilot - Grove Utd 3rds` | `Live pilot - Grove Utd 3rds` | `/work/rondo` |
| 3 | ShelterLink | `Built - with Assisi for review` | `Built - with Assisi for review` | `Built - with Assisi for review` | `/work/shelterlink` |
| 4 | Crosskennan Lane Animal Sanctuary | `Preview - in review` | `Preview - in review` | `Preview - in review` | `/work/crosskennan` |
| 5 | Assisi site and brand | `Built - awaiting sign-off` | `Built - awaiting sign-off` | `Built - awaiting sign-off` | `/work/assisi` |

## 3. Contact Form End-to-End Verification

Verified in headless Chrome via Playwright on both `/` (`#quote`, `idPrefix="mb"`) and `/contact` (`#quote-form`, `idPrefix="contact"`). To avoid sending real messages or reading env files, the local verification server used a synthetic build-time `NEXT_PUBLIC_FORMSPREE_ID` and Playwright intercepted `https://formspree.io/f/**` so no external request left localhost.

| Scenario | `/` (`#quote`) | `/contact` (`#quote-form`) | Notes |
| --- | --- | --- | --- |
| Empty submit validation | Pass | Pass | Shows summary alert (`4 highlighted fields`), 4 inline field errors, moves focus to name input. |
| Invalid email on blur | Pass | Pass | Shows `"That email address does not look right."` |
| Formspree HTTP 500 error | Pass | Pass | Shows fallback alert (`email` / `WhatsApp`), preserves user inputs, posts `{ form, kind: "formspree" }` to `/api/form-error` (`204`). |
| Network failure (`fetch` throws) | Pass | Pass | Shows fallback alert, posts `{ form, kind: "network" }` to `/api/form-error` (`204`). |
| Formspree HTTP 200 `{ ok: true }` | Pass | Pass | Sends `POST` JSON `{ name, email, enquiryType, message, _gotcha: "", _subject }` with `Accept: application/json`, shows `"Enquiry sent"` / `"Thanks, I have your note."`, moves focus to `[role="status"]`, kicker contrast `5.54:1` (fixed from `3.67:1`), resets cleanly on `"Send another enquiry"`. |
| Honeypot `_gotcha` filled | Pass | Pass | Suppresses Formspree POST and returns confirmation state. |
| `?topic=Charity%20or%20rescue` pre-select | N/A | Pass | Pre-selects `"Charity or rescue"` in the project type dropdown. |
| Live Formspree inbox delivery | Deferred to Ryan | Deferred to Ryan | Not tested against live Formspree to obey "Contact no one" and avoid touching Vercel env vars; test once on the Vercel preview where `NEXT_PUBLIC_FORMSPREE_ID` is configured. |

## 4. Layout, Tap Targets, and Console Checks

Tested `/`, `/work`, and `/contact` at `375px`, `768px`, and `1280px`:

- Horizontal overflow: `0px` across all 9 route/width combinations.
- Tap targets under 44px: `0` across all 9 route/width combinations.
- Application console / page errors: `0` (only expected local `/_vercel/insights/script.js` 404 off Vercel).

## 5. Screenshots

- Work carousel (`/#work`): `docs/rd-contact-01/work-carousel-375.png`, `docs/rd-contact-01/work-carousel-768.png`, `docs/rd-contact-01/work-carousel-1280.png`
- Homepage contact (`/#quote`): `docs/rd-contact-01/home-contact-375.png`, `docs/rd-contact-01/home-contact-768.png`, `docs/rd-contact-01/home-contact-1280.png`
- Contact page (`/contact`): `docs/rd-contact-01/contact-375.png`, `docs/rd-contact-01/contact-768.png`, `docs/rd-contact-01/contact-1280.png`
- Contact confirmation state (`/contact`): `docs/rd-contact-01/contact-confirmed-375.png`, `docs/rd-contact-01/contact-confirmed-768.png`, `docs/rd-contact-01/contact-confirmed-1280.png`
