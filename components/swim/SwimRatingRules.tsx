import { SWIM_THRESHOLDS as T } from "@/lib/swim/rating";

/** Lists the rating rules straight from the thresholds the engine uses. */
export function SwimRatingRules() {
  return (
    <section
      id="rating-rules"
      aria-labelledby="rating-rules-heading"
      className="mb-shell max-w-6xl scroll-mt-24 pb-12 sm:px-6"
    >
      <h2 id="rating-rules-heading" className="mb-h2 text-[var(--mb-ink)]">
        How the rating works
      </h2>
      <p className="mb-prose mt-3 text-[var(--mb-muted)]">
        These are starting thresholds. They have not been checked against RNLI guidance or signed
        off yet, so treat the rating as a rough read of the conditions, nothing more.
      </p>
      <dl className="mt-6 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
        <div className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
          <dt className="font-bold text-[var(--mb-ink)]">Red, any one of</dt>
          <dd className="mb-prose">
            <ul className="list-disc space-y-1 pl-5">
              <li>an active pollution alert, a swim restriction or a Poor water quality result</li>
              <li>waves over {T.waveRedOverM} m</li>
              <li>gusts over {T.gustRedOverKmh} km/h</li>
              <li>
                offshore wind over {T.offshoreWindRedOverKmh} km/h (blowing from the land, within 60
                degrees)
              </li>
              <li>thunder forecast in the next {T.thunderWindowHours} hours</li>
            </ul>
          </dd>
        </div>
        <div className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
          <dt className="font-bold text-[var(--mb-ink)]">Amber, any one of</dt>
          <dd className="mb-prose">
            <ul className="list-disc space-y-1 pl-5">
              <li>
                heavy rain in the last {T.rainWindowHours} hours (more than{" "}
                {T.heavyRainHourlyOverMm} mm in an hour)
              </li>
              <li>
                waves {T.waveAmberFromM} to {T.waveRedOverM} m
              </li>
              <li>water under {T.waterTempAmberUnderC} C</li>
              <li>
                gusts {T.gustAmberFromKmh} to {T.gustRedOverKmh} km/h
              </li>
              <li>
                no water quality result in the last {T.waterQualityMaxAgeDays} days during the
                bathing season (1 June to 15 September)
              </li>
            </ul>
          </dd>
        </div>
        <div className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
          <dt className="font-bold text-[var(--mb-ink)]">Green</dt>
          <dd className="mb-prose">None of the above, with every factor checked.</dd>
        </div>
        <div className="grid gap-1 py-4 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
          <dt className="font-bold text-[var(--mb-ink)]">Unknown</dt>
          <dd className="mb-prose">
            A source did not respond or has no reading for that spot, and nothing else is Red or
            Amber. A missing source never shows as Green. Inland lakes have no wave or water
            temperature model, so they never show Green.
          </dd>
        </div>
      </dl>
    </section>
  );
}
