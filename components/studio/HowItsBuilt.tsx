import type { BuildNotes } from "@/components/studio/case-studies";
import { GAME_BUILDS, type GameBuildSlug } from "@/components/studio/game-builds";
import { ExternalLinkIcon } from "@/components/studio/icons";

/*
 * "How it's built": stack, two or three lines of architecture, one hard
 * problem and its fix, and a GitHub link. Rows are skipped when the data has
 * nothing for them, so nothing is padded out or guessed.
 *
 * No monospace (.design/brief.md). Code names such as httpOnly or
 * html-to-image sit in the body face like any other word.
 */

type Row = { label: string; content: React.ReactNode };

function buildRows(
  stack: readonly string[],
  build: BuildNotes,
  styles: { text: string; link: string; sep: string },
): Row[] {
  const rows: Row[] = [];

  if (stack.length > 0) {
    rows.push({
      label: "Stack",
      content: (
        <p className={styles.text}>
          {stack.map((item, i) => (
            <span key={item}>
              {i > 0 ? (
                <span aria-hidden="true" className={styles.sep}>
                  /
                </span>
              ) : null}
              {i > 0 ? <span className="sr-only">, </span> : null}
              {item}
            </span>
          ))}
        </p>
      ),
    });
  }

  rows.push({
    label: "Architecture",
    content: (
      <div className="space-y-2">
        {build.architecture.map((line) => (
          <p key={line} className={styles.text}>
            {line}
          </p>
        ))}
      </div>
    ),
  });

  if (build.problem) {
    rows.push({
      label: "Hard problem",
      content: <p className={styles.text}>{build.problem.problem}</p>,
    });
    rows.push({
      label: "The fix",
      content: <p className={styles.text}>{build.problem.fix}</p>,
    });
  }

  if (build.repos && build.repos.length > 0) {
    rows.push({
      label: "Code",
      content: (
        <ul className="flex flex-col items-start">
          {build.repos.map((repo) => (
            <li key={repo.href}>
              <a
                href={repo.href}
                target="_blank"
                rel="noopener noreferrer"
                className={styles.link}
              >
                <span className="break-all">{repo.label}</span>
                <ExternalLinkIcon className="h-3.5 w-3.5 shrink-0" />
              </a>
            </li>
          ))}
        </ul>
      ),
    });
  }

  return rows;
}

/** Case study version: sits in the main column of CaseStudyView. */
export function CaseHowItsBuilt({
  stack,
  build,
  kicker,
}: {
  stack: readonly string[];
  build: BuildNotes;
  kicker: string;
}) {
  const rows = buildRows(stack, build, {
    text: "mb-prose",
    link: "mb-text-link",
    sep: "mb-stack-sep",
  });

  return (
    <section
      aria-labelledby="case-build-heading"
      className="border-t border-[var(--mb-line)] pt-10"
    >
      <p className="mb-kicker">{kicker}</p>
      <h2 id="case-build-heading" className="mb-h3 mt-2 text-[var(--mb-ink)]">
        How it&apos;s built
      </h2>
      <dl className="mt-5 divide-y divide-[var(--mb-line)] border-y border-[var(--mb-line)]">
        {rows.map((row) => (
          <div
            key={row.label}
            className="grid gap-1 py-4 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
          >
            <dt className="mb-kicker-muted">{row.label}</dt>
            <dd className="min-w-0">{row.content}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * Game page version. Uses the global --color-studio-* tokens through Tailwind,
 * so it reads the same on the (game) routes, which do not load studio.css.
 * `framed` gives it its own full-width slate band for pages with their own
 * background; leave it off inside a page that already has the studio shell.
 */
export function GameHowItsBuilt({
  game,
  framed = true,
}: {
  game: GameBuildSlug;
  framed?: boolean;
}) {
  const { name, stack, build } = GAME_BUILDS[game];
  const headingId = `${game}-build-heading`;
  const rows = buildRows(stack, build, {
    text: "font-studio-sans text-base leading-relaxed text-studio-muted",
    link: "inline-flex min-h-[44px] items-center gap-1.5 font-studio-sans text-sm font-bold text-studio-text underline decoration-studio-line-strong underline-offset-4 transition-colors hover:text-studio-accent",
    sep: "mx-[0.35em] text-studio-line-strong",
  });

  const inner = (
    <>
      <p className="font-studio-sans text-sm font-bold text-studio-accent">{name}</p>
      <h2
        id={headingId}
        className="mt-2 font-studio-display text-3xl font-extrabold leading-tight text-studio-text"
      >
        How it&apos;s built
      </h2>
      <dl className="mt-5 divide-y divide-studio-line border-y border-studio-line">
        {rows.map((row) => (
          <div
            key={row.label}
            className="grid gap-1 py-4 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-baseline sm:gap-6"
          >
            <dt className="font-studio-sans text-sm font-bold text-studio-faint">{row.label}</dt>
            <dd className="min-w-0">{row.content}</dd>
          </div>
        ))}
      </dl>
    </>
  );

  if (!framed) {
    return (
      <section
        aria-labelledby={headingId}
        className="mt-16 max-w-3xl border-t border-studio-line pt-10"
      >
        {inner}
      </section>
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      className="border-t border-studio-line bg-studio-bg text-studio-text"
    >
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">{inner}</div>
    </section>
  );
}
