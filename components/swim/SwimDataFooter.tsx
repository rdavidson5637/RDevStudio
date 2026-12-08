import { SWIM_DATA_SOURCES, SWIM_SAFETY_FOOTER_TEXT } from "@/lib/swim/sources";

export function SwimDataFooter() {
  return (
    <section
      aria-labelledby="swim-sources-heading"
      className="border-t border-[var(--mb-line)] py-12 sm:py-16"
    >
      <div className="mb-shell max-w-6xl sm:px-6">
        <div className="border-l-2 border-[var(--mb-accent)] bg-[var(--mb-surface)] p-5">
          <p className="font-bold text-[var(--mb-ink)]">Safety notice</p>
          <p className="mt-2 text-[var(--mb-muted)]">{SWIM_SAFETY_FOOTER_TEXT}</p>
        </div>

        <h2 id="swim-sources-heading" className="mb-h2 mt-10 text-[var(--mb-ink)]">
          Data from
        </h2>
        <p className="mb-prose mt-3 text-[var(--mb-muted)]">
          Every beach in this directory comes from official Ireland and Northern Ireland designated
          bathing water lists. Weather, sea, tide and water quality figures come from free public
          APIs.
        </p>

        <dl className="mt-6 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
          {SWIM_DATA_SOURCES.map((source) => (
            <div
              key={source.id}
              className="grid gap-1 py-4 sm:grid-cols-[18rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
            >
              <dt className="mb-step-title">
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-text-link inline-flex min-h-[44px] items-center"
                >
                  {source.name}
                </a>
              </dt>
              <dd className="mb-prose">
                <span>{source.description}</span>{" "}
                <span className="text-[var(--mb-tertiary)]">({source.licence})</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
