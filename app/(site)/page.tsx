import Image from "next/image";
import Link from "next/link";
import { ProductCover } from "@/components/covers";
import { CASE_STUDIES, HOME_CASE_SLUGS, type CaseStudy } from "@/components/studio/case-studies";
import { STUDIO_RHYTHM, STUDIO_WHATSAPP_URL } from "@/components/studio/content";
import { WhatsAppIcon } from "@/components/studio/icons";
import { FAQStructuredData } from "@/components/FAQStructuredData";
import { HeroPhones } from "@/components/studio/HeroPhones";
import { HomeWork } from "@/components/studio/HomeWork";
import { QuoteForm } from "@/components/studio/QuoteForm";
import {
  BUSINESS_PHONE_DISPLAY,
  BUSINESS_PHONE_TEL,
  CONTACT_EMAIL,
  STOUT_FINDER,
} from "@/lib/constants";
import { GAMES_CATALOG } from "@/lib/games-catalog";
import { HOME_FAQ } from "@/lib/home-faq";
import { createPageMetadata } from "@/lib/metadata";

export const metadata = createPageMetadata({
  title: "Websites and web apps for Northern Ireland businesses and charities",
  description:
    "Websites and web apps for NI businesses and charities, built in Carrickfergus. Work includes RV's Cold Brew, Rondo and ShelterLink. Free for charities.",
  path: "/",
});

/**
 * Client order comes from HOME_CASE_SLUGS, with Rondo after RV's Cold Brew.
 * Every fact is read from CASE_STUDIES so the homepage cannot drift from /work.
 */
const [FIRST_SLUG, ...OTHER_SLUGS] = HOME_CASE_SLUGS;
const WORK: readonly CaseStudy[] = [FIRST_SLUG, "rondo", ...OTHER_SLUGS].flatMap((slug) => {
  const study = CASE_STUDIES.find((item) => item.slug === slug);
  return study ? [study] : [];
});

const GAME_NAMES: Record<string, string> = {
  "champions-draft": "Champions Draft",
  "rugby-draft": "Rugby Draft",
  "pub-quiz": "Pub Quiz",
};

const HOME_LAB_PROJECTS = [
  {
    id: "stars",
    title: "Stargazing Tonight",
    href: "/stars",
    description:
      "Is it worth going out tonight? Cloud, moon, ISS passes and dark sky sites for Belfast and beyond.",
  },
  {
    id: "swim",
    title: "Sea Swim Checker",
    href: "/swim",
    description:
      "Red, Amber or Green ratings for 187 designated beaches in Ireland and Northern Ireland. The thresholds are starting values, not signed off yet.",
  },
] as const;

/** One list for the games and projects grid. `id` picks the code-drawn cover. */
const PLAYABLE = [
  ...GAMES_CATALOG.map((game) => ({
    id: game.id,
    title: GAME_NAMES[game.id] ?? game.title,
    href: game.href,
    description: game.description,
    external: false,
  })),
  {
    id: "stout-finder",
    title: STOUT_FINDER.label,
    href: STOUT_FINDER.href,
    description: STOUT_FINDER.description,
    external: true,
  },
  ...HOME_LAB_PROJECTS.map((project) => ({ ...project, external: false })),
];

const HANDOVER = [
  { term: "The domain", detail: "It's yours, not mine." },
  { term: "The content", detail: "Every word and photo on the site." },
  { term: "The code", detail: "Handed over at launch along with the site." },
  {
    term: "After launch",
    detail: "An optional care plan if you want me to keep it updated. Nothing more to pay if you don't.",
  },
] as const;

export default function HomePage() {
  return (
    <div>
      {/* 1. Hero: what I build and for whom, beside three real builds on phones */}
      <section aria-labelledby="hero-heading" className="mb-hero">
        <div className="mb-hero-copy">
          <h1 id="hero-heading" className="mb-hero-title text-[var(--mb-ink)]">
            Websites and web apps for Northern Ireland businesses and charities.
          </h1>
          <p className="mb-lede mt-6 max-w-[34rem]">
            I build them myself in Carrickfergus and check every one on a real phone. At launch the
            domain, the content and the code are yours.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2">
            <a href="#quote" className="mb-btn-primary mb-btn-lg w-full sm:w-auto">
              Ask me for a quote
            </a>
            <a
              href={STUDIO_WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mb-text-link"
            >
              <WhatsAppIcon className="h-4 w-4 shrink-0" />
              Message me on WhatsApp
            </a>
          </div>
          <p className="mb-body mt-5">Registered charities get their site free.</p>
        </div>
        <HeroPhones />
      </section>

      {/* 2. Work: every project on the page, real screens where approved */}
      <section
        id="work"
        aria-labelledby="work-heading"
        className="mb-section-pad scroll-mt-24"
      >
        <div className="mb-shell max-w-6xl sm:px-6">
          <h2 id="work-heading" className="mb-h2 max-w-[22ch] text-[var(--mb-ink)]">
            Built for a cold brew counter, a football team and two animal sanctuaries
          </h2>

          <HomeWork items={WORK} />

          <Link href="/work" className="mb-btn-secondary mt-12">
            Every project, including concept builds for trades and a salon
          </Link>
        </div>
      </section>

      {/* 3. How a job runs (a real sequence) and what you own at the end */}
      <section
        id="process"
        aria-labelledby="process-heading"
        className="mb-section-pad scroll-mt-24 border-t border-[var(--mb-line)] bg-[var(--mb-surface)]"
      >
        <div className="mb-shell max-w-6xl sm:px-6">
          <h2 id="process-heading" className="mb-h2 max-w-[20ch] text-[var(--mb-ink)]">
            A fixed quote in writing, half up front, half at launch
          </h2>
          <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-10">
            {STUDIO_RHYTHM.map((item) => (
              <li key={item.step} className="grid grid-cols-[3rem_minmax(0,1fr)] sm:block">
                <span className="mb-num mb-num-step">{Number(item.step)}</span>
                <div className="min-w-0 sm:mt-3">
                  <h3 className="mb-step-title">{item.title}</h3>
                  <p className="mb-prose mt-1.5">{item.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-14 grid gap-8 border-t border-[var(--mb-line)] pt-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <h3 className="mb-h3 text-[var(--mb-ink)]">What you own at launch</h3>
              <Link href="/services" className="mb-text-link mt-3">
                What I build: websites, social and content
              </Link>
            </div>
            <dl className="grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:col-span-8">
              {HANDOVER.map((item) => (
                <div key={item.term}>
                  <dt className="mb-step-title">{item.term}</dt>
                  <dd className="mb-prose mt-1">{item.detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* 4. Games and projects, each with its code-drawn cover. Two lead, the rest sit smaller underneath. */}
      <section
        id="games"
        aria-labelledby="games-heading"
        className="mb-section-pad scroll-mt-24 border-t border-[var(--mb-line)]"
      >
        <div className="mb-shell max-w-6xl sm:px-6">
          <div className="grid gap-4 md:grid-cols-2 md:items-end md:gap-12">
            <h2 id="games-heading" className="mb-h2 max-w-[20ch] text-[var(--mb-ink)]">
              Games and projects I made that run in your browser
            </h2>
            <div>
              <p className="mb-body">
                Free to play, no sign-up. The Lab has the rest, including Longest Word and the Draft
                Analyser.
              </p>
              <Link href="/lab" className="mb-text-link">
                Everything in the Lab
              </Link>
            </div>
          </div>

          <ul className="mb-play-grid mt-10">
            {PLAYABLE.map((item) => (
              <li key={item.id} className="min-w-0">
                <a
                  href={item.href}
                  className="mb-play group"
                  {...(item.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                >
                  <ProductCover slug={item.id} initial={item.title} />
                  <h3 className="mb-h3 mt-4">{item.title}</h3>
                  {item.external ? <span className="sr-only"> (opens in a new tab)</span> : null}
                  <p className="mb-prose mt-1">{item.description}</p>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 5. Questions people ask before they get in touch. HOME_FAQ also drives the FAQPage JSON-LD. */}
      <section
        id="faq"
        aria-labelledby="faq-heading"
        className="mb-section-pad scroll-mt-24 border-t border-[var(--mb-line)] bg-[var(--mb-surface)]"
      >
        <FAQStructuredData items={HOME_FAQ} />
        <div className="mb-shell max-w-6xl sm:px-6">
          <h2 id="faq-heading" className="mb-h2 text-[var(--mb-ink)]">
            Common questions
          </h2>
          <ul className="mt-10 grid gap-x-12 gap-y-8 md:grid-cols-2 lg:grid-cols-3 lg:gap-y-10">
            {HOME_FAQ.map((item) => (
              <li key={item.question}>
                <h3 className="mb-faq-q text-[var(--mb-ink)]">{item.question}</h3>
                <p className="mb-prose mt-2">{item.answer}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 6. Ryan and Rudi, then the quote form. Slate: the Naples footer is the page's one light block. */}
      <section
        id="about"
        aria-labelledby="about-heading"
        className="mb-section-pad scroll-mt-24 border-t border-[var(--mb-line)] text-[var(--mb-ink)]"
      >
        <div className="mb-shell max-w-6xl sm:px-6">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-start lg:gap-14">
            <div className="grid grid-cols-2 gap-4 lg:col-span-5">
              <figure>
                <Image
                  src="/images/ryan-davidson.jpg"
                  alt="Ryan Davidson in his graduation gown outside the Lanyon Building at Queen's University Belfast."
                  width={752}
                  height={1024}
                  sizes="(max-width: 1024px) 50vw, 240px"
                  className="aspect-[4/5] w-full object-cover"
                />
                <figcaption className="mb-caption mt-2">
                  Me at Queen&apos;s, MSc in Software Development with Commendation.
                </figcaption>
              </figure>
              <figure>
                <Image
                  src="/images/rudi/rudi-scarf.jpg"
                  alt="Rudi, a black and tan dog, wearing an Arsenal scarf at home."
                  width={472}
                  height={631}
                  sizes="(max-width: 1024px) 50vw, 240px"
                  className="aspect-[4/5] w-full object-cover"
                />
                <figcaption className="mb-caption mt-2">Rudi, in his Arsenal scarf.</figcaption>
              </figure>
            </div>

            <div className="lg:col-span-7">
              <h2 id="about-heading" className="mb-h2 text-[var(--mb-ink)]">
                Ryan and Rudi, Carrickfergus
              </h2>
              <p className="mb-body mt-5 max-w-[var(--mb-measure)]">
                RDev Studio is me. I build for Northern Ireland small businesses, trades, community
                projects and charities, and I check every site on a real phone before it goes live.
                You talk to me the whole way through, by WhatsApp, email or a call.
              </p>
              <Link href="/about" className="mb-text-link mt-5">
                More about me
              </Link>
            </div>
          </div>

          <div
            id="quote"
            className="mt-16 grid scroll-mt-24 gap-10 border-t border-[var(--mb-line)] pt-12 lg:grid-cols-12 lg:gap-14"
          >
            <div className="lg:col-span-5">
              <h2 className="mb-h2 text-[var(--mb-ink)]">Tell me what you need</h2>
              <p className="mb-body mt-2">I reply within one working day.</p>
              <p className="mb-body mt-1">
                Or call{" "}
                <a href={BUSINESS_PHONE_TEL} className="mb-text-link">
                  {BUSINESS_PHONE_DISPLAY}
                </a>
              </p>
              <p className="mb-body mt-4">
                Send a short note and I&apos;ll come back with next steps and a fixed quote. WhatsApp
                is quickest if you want to send a link or a photo.
              </p>
              <div className="mt-6 space-y-3">
                <a
                  href={STUDIO_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link"
                >
                  <WhatsAppIcon className="h-4 w-4 shrink-0" />
                  Message me on WhatsApp
                </a>
                <p className="mb-prose">
                  Or email{" "}
                  <a href={`mailto:${CONTACT_EMAIL}`} className="mb-text-link">
                    {CONTACT_EMAIL}
                  </a>
                </p>
              </div>
            </div>

            <div className="mb-on-surface mb-panel text-[var(--mb-ink)] lg:col-span-7">
              <QuoteForm />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
