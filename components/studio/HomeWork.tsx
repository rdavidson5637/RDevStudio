import Link from "next/link";
import type { CaseStudy } from "@/components/studio/case-studies";
import { ExternalLinkIcon } from "@/components/studio/icons";
import { ProjectPreview } from "@/components/studio/ProjectVisual";

/**
 * Selected work on the homepage, all of it on the page at once.
 * Name, context, status, summary, visual and links come straight from CaseStudy
 * so the homepage cannot drift from /work or /work/[slug].
 * The first project with a screenshot leads at full width, the other projects
 * with screenshots sit side by side, and projects whose screens are not
 * approved yet are text only.
 */
function ProjectText({ study }: { study: CaseStudy }) {
  const live = study.link?.external ? study.link : undefined;
  return (
    <div className="min-w-0">
      <h3 className="mb-h3 text-[var(--mb-ink)]">
        <Link href={`/work/${study.slug}`} className="mb-title-link">
          {study.name}
        </Link>
      </h3>
      <p className="mb-prose text-[var(--mb-tertiary)]">{study.context}.</p>
      <p className="mb-prose mt-3">{study.summary}</p>
      <p className="mb-status-line mt-3">{study.status}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-6">
        <Link href={`/work/${study.slug}`} className="mb-text-link">
          View case study<span className="sr-only">: {study.name}</span>
        </Link>
        {live ? (
          <a href={live.href} target="_blank" rel="noopener noreferrer" className="mb-text-link">
            {live.label}
            <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : null}
      </div>
    </div>
  );
}

export function HomeWork({ items }: { items: readonly CaseStudy[] }) {
  const [lead, ...pictured] = items.filter((study) => study.shots?.length);
  const textOnly = items.filter((study) => !study.shots?.length);
  if (!lead) return null;

  return (
    <div className="mt-10 space-y-14 sm:mt-12 lg:space-y-20">
      <article className="grid gap-6 lg:grid-cols-12 lg:items-end lg:gap-12">
        <div className="min-w-0 lg:col-span-8">
          <ProjectPreview study={lead} size="featured" />
        </div>
        <div className="min-w-0 lg:col-span-4">
          <ProjectText study={lead} />
        </div>
      </article>

      <div className="grid gap-14 md:grid-cols-2 md:gap-10 lg:gap-12">
        {pictured.map((study) => (
          <article key={study.slug} className="min-w-0 space-y-5">
            <ProjectPreview study={study} />
            <ProjectText study={study} />
          </article>
        ))}
      </div>

      <div className="grid gap-10 border-t border-[var(--mb-line)] pt-10 md:grid-cols-2 lg:gap-12">
        {textOnly.map((study) => (
          <article key={study.slug}>
            <ProjectText study={study} />
          </article>
        ))}
      </div>
    </div>
  );
}
