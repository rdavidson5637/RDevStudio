import { bearingToCompass, normalizeBearing } from "@/lib/swim/coordinates";

interface WindArrowProps {
  /** Direction the wind blows from, degrees. */
  fromDeg: number;
  /** Beach facing bearing, degrees out to water. */
  facingBearing: number;
}

/**
 * Plan view with north up. The line shows the beach facing out to sea; the
 * arrow points the way the wind is blowing.
 */
export function WindArrow({ fromDeg, facingBearing }: WindArrowProps) {
  const toward = normalizeBearing(fromDeg + 180);
  return (
    <svg
      viewBox="0 0 64 64"
      width="64"
      height="64"
      role="img"
      aria-label={`Wind from ${bearingToCompass(fromDeg)}, blowing toward ${bearingToCompass(toward)}. Beach faces ${bearingToCompass(facingBearing)}.`}
      className="shrink-0 text-[var(--mb-ink)]"
    >
      <circle cx="32" cy="32" r="30" fill="none" stroke="var(--mb-line-strong)" strokeWidth="1" />
      <text x="32" y="10" textAnchor="middle" fontSize="8" fill="var(--mb-tertiary)">
        N
      </text>
      <g transform={`rotate(${normalizeBearing(facingBearing)} 32 32)`}>
        <line
          x1="32"
          y1="32"
          x2="32"
          y2="6"
          stroke="var(--mb-tertiary)"
          strokeWidth="2"
          strokeDasharray="3 3"
        />
      </g>
      <g transform={`rotate(${toward} 32 32)`}>
        <line x1="32" y1="50" x2="32" y2="18" stroke="currentColor" strokeWidth="3" />
        <path d="M32 12 L25 22 L39 22 Z" fill="currentColor" />
      </g>
    </svg>
  );
}
