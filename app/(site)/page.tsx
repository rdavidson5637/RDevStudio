import Image from "next/image";
import Link from "next/link";
import { CASE_STUDIES, HOME_CASE_SLUGS, type CaseStudy } from "@/components/studio/case-studies";
import { STUDIO_RHYTHM, STUDIO_WHATSAPP_URL } from "@/components/studio/content";
import { WhatsAppIcon } from "@/components/studio/icons";
import { FAQStructuredData } from "@/components/FAQStructuredData";
import { ProjectPreview } from "@/components/studio/ProjectVisual";
import { QuoteForm } from "@/components/studio/QuoteForm";
import { WorkCarousel } from "@/components/studio/WorkCarousel";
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
 * Hero featured card. RV's Cold Brew replaces Rondo here once RV's is live on its own domain
 * (still on rvscoldbrew.vercel.app). Until then it is Rondo.
 */
const FEATURED = CASE_STUDIES.find((study) => study.slug === "rondo");

/**
 * Selected Work carousel order from RD-CAROUSEL-01 / RD-WORK-01.
 * Name, summary, context, link, visual and status label all come directly
 * from CASE_STUDIES via HOME_CASE_SLUGS so the carousel cannot drift from
 * /work or the individual case study pages.
 */
const WORK: readonly CaseStudy[] = HOME_CASE_SLUGS.flatMap((slug) => {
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
    shortLabel: "Stars",
    href: "/stars",
    description:
      "Is it worth going out tonight? Cloud, moon, ISS passes and dark sky sites for Belfast and beyond.",
  },
  {
    id: "swim",
    title: "Sea Swim Checker",
    shortLabel: "Sea Swim",
    href: "/swim",
    description:
      "Red, Amber or Green ratings for 187 designated beaches in Ireland and Northern Ireland. The thresholds are starting values, not signed off yet.",
  },
] as const;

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
      {/* 1. Hero: what I build and where, then Rondo as the featured card (RV's takes the spot once it is on its own domain) */}
      <section
        aria-labelledby="hero-heading"
        className="mb-shell mb-page-intro grid max-w-6xl gap-10 sm:px-6 lg:grid-cols-12 lg:gap-x-12 lg:gap-y-10"
      >
        <div className="lg:col-span-7 lg:row-start-1">
          <h1 id="hero-heading" className="mb-hero-title max-w-[16ch] text-[var(--mb-ink)]">
            Websites and web apps for Northern Ireland businesses and charities.
          </h1>
          <p className="mb-lede mt-6 max-w-[var(--mb-measure)]">
            Built in Carrickfergus. Recent work: RV&apos;s Cold Brew, Rondo, ShelterLink.
          </p>
          <p className="mb-body mt-3 max-w-[var(--mb-measure)]">
            Registered charities get theirs free.
          </p>
          <a href="#quote" className="mb-btn-primary mt-6 w-full sm:w-auto">
            Ask me for a quote
          </a>
        </div>

        {FEATURED ? (
          <>
            <div className="min-w-0 w-full lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:self-center">
              <ProjectPreview study={FEATURED} size="featured" />
            </div>

            <div className="lg:col-span-7 lg:row-start-2 lg:self-end">
              <h2 className="mb-h3 text-[var(--mb-ink)]">
                <Link href={`/work/${FEATURED.slug}`} className="mb-title-link">
                  {FEATURED.name}
                </Link>
              </h2>
              <p className="mb-caption mt-1 text-[var(--mb-tertiary)]">
                {FEATURED.context}.
              </p>
              <p className="mb-prose mt-2 max-w-[var(--mb-measure)]">{FEATURED.summary}</p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
                {FEATURED.link?.external ? (
                  <a
                    href={FEATURED.link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mb-btn-secondary w-full sm:w-auto"
                  >
                    {FEATURED.link.label}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
      </section>

      {/* 2. Client work: alternating rows, real screens where approved */}
      <section
        id="work"
        aria-labelledby="work-heading"
        className="mb-section-pad scroll-mt-24 border-t border-[var(--mb-line)]"
      >
        <div className="mb-shell max-w-6xl sm:px-6">
          <h2 id="work-heading" className="mb-h2 max-w-[22ch] text-[var(--mb-ink)]">
            Built for Assisi, Crosskennan Lane and RV&apos;s Cold Brew
          </h2>
          <p className="mb-body mt-4 max-w-[var(--mb-measure)]">
            Sanctuaries and a cold brew counter in the Great Northern Mall. Each one links to the real
            thing where it&apos;s public.
          </p>

          <WorkCarousel items={WORK} />

          <Link href="/work" className="mb-text-link mt-14">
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
        <div className="mb-shell grid max-w-6xl gap-12 sm:px-6 lg:grid-cols-12 lg:gap-14">
          <div className="lg:col-span-7">
            <h2 id="process-heading" className="mb-h2 max-w-[20ch] text-[var(--mb-ink)]">
              A fixed quote in writing, half up front, half at launch
            </h2>
            <ol className="mt-10 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
              {STUDIO_RHYTHM.map((item) => (
                <li
                  key={item.step}
                  className="grid gap-2 py-5 sm:grid-cols-[3.5rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
                >
                  <span className="mb-num">{Number(item.step)}</span>
                  <div className="min-w-0 max-w-[var(--mb-measure)]">
                    <p className="mb-step-title">{item.title}</p>
                    <p className="mb-prose mt-1.5">{item.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="lg:col-span-5 lg:pt-2">
            <h3 className="mb-h3 text-[var(--mb-ink)]">What you own at launch</h3>
            <dl className="mt-6 space-y-5">
              {HANDOVER.map((item) => (
                <div key={item.term}>
                  <dt className="mb-step-title">{item.term}</dt>
                  <dd className="mb-prose mt-1">{item.detail}</dd>
                </div>
              ))}
            </dl>
            <Link href="/services" className="mb-text-link mt-8">
              What I build: websites, social and content
            </Link>
          </div>
        </div>
      </section>

      {/* 4. Questions people ask before they get in touch. HOME_FAQ also drives the FAQPage JSON-LD. */}
      <section
        id="faq"
        aria-labelledby="faq-heading"
        className="mb-section-pad scroll-mt-24 border-t border-[var(--mb-line)]"
      >
        <FAQStructuredData items={HOME_FAQ} />
        <div className="mb-shell grid max-w-6xl gap-10 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <h2 id="faq-heading" className="mb-h2 text-[var(--mb-ink)]">
              Common questions
            </h2>
          </div>

          <ul className="divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)] lg:col-span-8">
            {HOME_FAQ.map((item) => (
              <li key={item.question} className="py-5">
                <h3 className="mb-faq-q text-[var(--mb-ink)]">{item.question}</h3>
                <p className="mb-prose mt-1.5 max-w-[var(--mb-measure)]">{item.answer}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 5. Games and tools: a plain ruled list, below the client path. Phones get the name and a link only. Everything else lives in the Lab. */}
      <section
        id="games"
        aria-labelledby="games-heading"
        className="mb-page-intro scroll-mt-24 border-t border-[var(--mb-line)]"
      >
        <div className="mb-shell grid max-w-6xl gap-10 sm:px-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <h2 id="games-heading" className="mb-h2 text-[var(--mb-ink)]">
              Games and projects I made that run in your browser
            </h2>
            <p className="mb-body mt-4">
              Free to play, no sign-up. The Lab has the rest, including Longest Word and the Draft
              Analyser.
            </p>
            <Link href="/lab" className="mb-text-link mt-5">
              Everything in the Lab
            </Link>
          </div>

          <ul className="divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)] lg:col-span-8">
            {GAMES_CATALOG.map((game) => {
              const name = GAME_NAMES[game.id] ?? game.title;
              return (
                <li key={game.id} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:gap-6 sm:py-5">
                  <Image
                    src={game.screenshotSrc}
                    alt={`${name} screenshot`}
                    width={1024}
                    height={576}
                    sizes="160px"
                    className="aspect-[16/9] w-full border border-[var(--mb-line)] object-cover"
                  />
                  <div className="min-w-0">
                    <h3 className="mb-step-title text-[var(--mb-ink)]">{name}</h3>
                    <p className="mb-prose mt-1 hidden sm:block">{game.description}</p>
                  </div>
                  <Link
                    href={game.href}
                    className="mb-text-link min-h-11 justify-self-end"
                  >
                    <span>
                      Play
                      <span className="sr-only sm:not-sr-only"> {name}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
            <li className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:gap-6 sm:py-5">
              <Image
                src="/images/stout-finder/pub-1280.png"
                alt="Stout Finder screenshot"
                width={1280}
                height={800}
                sizes="160px"
                className="aspect-[16/9] w-full border border-[var(--mb-line)] object-cover"
              />
              <div className="min-w-0">
                <h3 className="mb-step-title text-[var(--mb-ink)]">{STOUT_FINDER.label}</h3>
                <p className="mb-prose mt-1 hidden sm:block">{STOUT_FINDER.description}</p>
              </div>
              <a
                href={STOUT_FINDER.href}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-text-link min-h-11 justify-self-end"
              >
                <span>
                  Open
                  <span className="sr-only sm:not-sr-only"> Stout Finder</span>
                </span>
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
            {HOME_LAB_PROJECTS.map((project) => (
              <li
                key={project.id}
                className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-4 py-3 sm:grid-cols-[10rem_minmax(0,1fr)_auto] sm:gap-6 sm:py-5"
              >
                <div
                  aria-hidden="true"
                  className="flex aspect-[16/9] w-full flex-col overflow-hidden border border-[var(--mb-line)] bg-[var(--mb-surface)]"
                >
                  <div className="border-b border-[var(--mb-line)] bg-[var(--mb-raised)] px-2 py-0.5">
                    <span className="mb-caption block truncate text-[var(--mb-muted)]">
                      {project.href}
                    </span>
                  </div>
                  <div className="flex flex-1 items-end px-2 py-1.5">
                    <span className="mb-preview-title truncate text-[var(--mb-ink)]">
                      {project.shortLabel}
                    </span>
                  </div>
                </div>
                <div className="min-w-0">
                  <h3 className="mb-step-title text-[var(--mb-ink)]">{project.title}</h3>
                  <p className="mb-prose mt-1 hidden sm:block">{project.description}</p>
                </div>
                <Link
                  href={project.href}
                  className="mb-text-link min-h-11 justify-self-end"
                >
                  <span>
                    Open
                    <span className="sr-only sm:not-sr-only"> {project.title}</span>
                  </span>
                </Link>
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
              <p className="mb-body mt-4 max-w-[var(--mb-measure)]">
                Registered charities get their site free. Other rescues and community groups, get in
                touch and we&apos;ll work something out.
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
              <h3 className="mb-h3 text-[var(--mb-ink)]">Tell me what you need</h3>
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
