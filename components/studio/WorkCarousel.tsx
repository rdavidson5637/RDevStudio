"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import type { CaseStudy } from "@/components/studio/case-studies";
import { ExternalLinkIcon } from "@/components/studio/icons";
import { ProjectPreview } from "@/components/studio/ProjectVisual";

export type WorkCarouselItem = {
  study: CaseStudy;
  /** Status label shown on the slide. Comes from RD-CAROUSEL-01 / RD-WORK-01, or the study itself where the brief says to leave it as-is. */
  statusLabel: string;
};

const SWIPE_THRESHOLD_PX = 40;

/**
 * Selected Work carousel for the homepage Work section.
 * One project at a time, with previous/next buttons, numbered slide
 * buttons, swipe on touch screens and arrow-key navigation when focus
 * is inside the carousel. No autoplay.
 */
export function WorkCarousel({ items }: { items: readonly WorkCarouselItem[] }) {
  const [index, setIndex] = useState(0);
  const regionRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swipedAt = useRef(0);

  const count = items.length;
  const goTo = useCallback(
    (next: number) => {
      setIndex(((next % count) + count) % count);
    },
    [count],
  );

  if (count === 0) return null;
  const active = items[index];
  const { study } = active;
  const live = study.link?.external ? study.link : undefined;

  return (
    <div
      ref={regionRef}
      role="region"
      aria-roledescription="carousel"
      aria-label="Selected work"
      tabIndex={-1}
      className="mt-12"
      onKeyDown={(event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        event.preventDefault();
        goTo(index + (event.key === "ArrowRight" ? 1 : -1));
        // The slide links unmount on change, so keep focus on the region.
        regionRef.current?.focus({ preventScroll: true });
      }}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        touchStart.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(event) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start) return;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) < SWIPE_THRESHOLD_PX || Math.abs(dx) <= Math.abs(dy)) return;
        swipedAt.current = Date.now();
        goTo(index + (dx < 0 ? 1 : -1));
      }}
      onClickCapture={(event) => {
        // A swipe that ends on a link should not also open the link.
        if (Date.now() - swipedAt.current < 350) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {`Project ${index + 1} of ${count}: ${study.name}`}
      </div>

      <article
        key={study.slug}
        role="group"
        aria-roledescription="slide"
        aria-label={`${index + 1} of ${count}: ${study.name}`}
        className="grid gap-8 md:grid-cols-12 md:items-center md:gap-10"
      >
        <div className="min-w-0 md:col-span-7">
          <ProjectPreview study={study} size="compact" />
        </div>

        <div className="min-w-0 md:col-span-5">
          <h3 className="mb-h3 text-[var(--mb-ink)]">
            <Link href={`/work/${study.slug}`} className="mb-title-link">
              {study.name}
            </Link>
          </h3>
          <p className="mb-caption mt-1 text-[var(--mb-tertiary)]">{study.context}.</p>
          <p className="mb-status-line mt-2">{active.statusLabel}</p>
          <p className="mb-prose mt-4">{study.summary}</p>

          <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href={`/work/${study.slug}`} className="mb-btn-secondary">
              View case study
            </Link>
            {live ? (
              <a
                href={live.href}
                target="_blank"
                rel="noopener noreferrer"
                className="mb-text-link text-[var(--mb-muted)]"
              >
                {live.label}
                <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : null}
          </div>
        </div>
      </article>

      <div className="mt-10 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-[var(--mb-line)] pt-6">
        <button
          type="button"
          onClick={() => goTo(index - 1)}
          aria-label={`Previous project, ${items[(index - 1 + count) % count].study.name}`}
          className="mb-btn-secondary min-w-11"
        >
          Previous
        </button>

        <div className="flex flex-wrap items-center gap-1" aria-label="Choose project">
          {items.map((item, slideIndex) => (
            <button
              key={item.study.slug}
              type="button"
              onClick={() => goTo(slideIndex)}
              aria-label={`Show ${item.study.name}`}
              aria-current={slideIndex === index ? "true" : undefined}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-sm font-bold tabular-nums transition-colors ${
                slideIndex === index
                  ? "text-[var(--mb-link)] underline decoration-2 underline-offset-8"
                  : "text-[var(--mb-muted)] hover:text-[var(--mb-ink)]"
              }`}
            >
              {slideIndex + 1}
              <span className="sr-only">: {item.study.name}</span>
            </button>
          ))}
        </div>

        <p className="mb-caption" aria-hidden="true">
          {index + 1} of {count}
        </p>

        <button
          type="button"
          onClick={() => goTo(index + 1)}
          aria-label={`Next project, ${items[(index + 1) % count].study.name}`}
          className="mb-btn-secondary ml-auto min-w-11"
        >
          Next
        </button>
      </div>
    </div>
  );
}
