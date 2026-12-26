"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import type { CaseStudy } from "@/components/studio/case-studies";
import { ExternalLinkIcon } from "@/components/studio/icons";
import { ProjectPreview } from "@/components/studio/ProjectVisual";

const SWIPE_THRESHOLD_PX = 40;

/** Matches Tailwind's md breakpoint, where the stack becomes one project at a time. */
function isStacked() {
  return !window.matchMedia("(min-width: 768px)").matches;
}

/**
 * Selected Work carousel for the homepage Work section.
 * Reads name, context, status, summary, visual and links straight from CaseStudy
 * so homepage slides cannot drift from /work or /work/[slug].
 * Phones (below md): every project stacked down the page, no controls.
 * Wider screens: one project at a time, with previous/next buttons, numbered
 * buttons, swipe on touch screens and arrow-key navigation when focus is
 * inside the section. No autoplay.
 */
export function WorkCarousel({ items }: { items: readonly CaseStudy[] }) {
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
  const study = items[index];

  return (
    <div
      ref={regionRef}
      role="region"
      aria-label="Selected work"
      tabIndex={-1}
      className="mt-12"
      onKeyDown={(event) => {
        if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
        if (isStacked()) return;
        event.preventDefault();
        const active = document.activeElement;
        const focusInsideSlide =
          active instanceof HTMLElement && active.closest("[data-slide]") !== null;
        goTo(index + (event.key === "ArrowRight" ? 1 : -1));
        // Only pull focus back to the region if the active element lives inside the slide being hidden.
        if (focusInsideSlide) {
          regionRef.current?.focus({ preventScroll: true });
        }
      }}
      onTouchStart={(event) => {
        const touch = event.touches[0];
        touchStart.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(event) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start || isStacked()) return;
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

      {/* Every project is in the page HTML so each case study link is crawlable.
          Phones show them all; from md up only the current one is shown. */}
      {items.map((slideStudy, slideIndex) => {
        const slideLive = slideStudy.link?.external ? slideStudy.link : undefined;
        const current = slideIndex === index;
        return (
          <div
            key={slideStudy.slug}
            data-slide
            role="group"
            aria-label={`${slideIndex + 1} of ${count}: ${slideStudy.name}`}
            className={`grid gap-8 md:grid-cols-12 md:items-center md:gap-10 ${
              current ? "" : "md:hidden"
            } ${
              slideIndex > 0
                ? "mt-12 border-t border-[var(--mb-line)] pt-12 md:mt-0 md:border-t-0 md:pt-0"
                : ""
            }`}
          >
            {/* With no screenshot yet, the visual is a box repeating the text below it. Phones skip it. */}
            <div
              className={`min-w-0 md:col-span-7 ${slideStudy.shots?.length ? "" : "hidden md:block"}`}
            >
              <ProjectPreview study={slideStudy} size="compact" />
            </div>

            <div className="min-w-0 md:col-span-5">
              <h3 className="mb-h3 text-[var(--mb-ink)]">
                <Link href={`/work/${slideStudy.slug}`} className="mb-title-link">
                  {slideStudy.name}
                </Link>
              </h3>
              <p className="mb-caption mt-1 text-[var(--mb-tertiary)]">{slideStudy.context}.</p>
              <p className="mb-status-line mt-2">{slideStudy.status}</p>
              <p className="mb-prose mt-4">{slideStudy.summary}</p>

              <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
                <Link href={`/work/${slideStudy.slug}`} className="mb-btn-secondary">
                  View case study
                </Link>
                {slideLive ? (
                  <a
                    href={slideLive.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mb-text-link text-[var(--mb-muted)]"
                  >
                    {slideLive.label}
                    <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}

      {/* Hidden on phones, where every project is already on the page. */}
      <div className="mt-10 hidden md:grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-3 border-t border-[var(--mb-line)] pt-6">
        <button
          type="button"
          onClick={() => goTo(index - 1)}
          aria-label={`Previous project, ${items[(index - 1 + count) % count].name}`}
          className="mb-btn-secondary col-start-1 row-start-1 min-w-11"
        >
          Previous
        </button>

        <div
          role="group"
          aria-label="Choose project"
          className="col-start-2 row-start-1 flex flex-wrap items-center gap-1"
        >
          {items.map((slideStudy, slideIndex) => (
            <button
              key={slideStudy.slug}
              type="button"
              onClick={() => goTo(slideIndex)}
              aria-current={slideIndex === index ? "true" : undefined}
              className={`inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-sm font-bold tabular-nums transition-colors ${
                slideIndex === index
                  ? "text-[var(--mb-link)] underline decoration-2 underline-offset-8"
                  : "text-[var(--mb-muted)] hover:text-[var(--mb-ink)]"
              }`}
            >
              {slideIndex + 1}
              <span className="sr-only">: {slideStudy.name}</span>
            </button>
          ))}
          <p className="mb-caption ml-2" aria-hidden="true">
            {index + 1} of {count}
          </p>
        </div>

        <button
          type="button"
          onClick={() => goTo(index + 1)}
          aria-label={`Next project, ${items[(index + 1) % count].name}`}
          className="mb-btn-secondary col-start-3 row-start-1 min-w-11 justify-self-end"
        >
          Next
        </button>
      </div>
    </div>
  );
}
