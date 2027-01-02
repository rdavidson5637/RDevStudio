import { chalk, CoverFrame, faint, kit, line } from "./CoverFrame";

/** The Plough, with its two pointer stars lined up on Polaris. */
const PLOUGH = [
  { x: 52, y: 62 },
  { x: 84, y: 54 },
  { x: 110, y: 68 },
  { x: 138, y: 80 },
  { x: 146, y: 110 },
  { x: 192, y: 112 },
  { x: 198, y: 76 },
];

const FIELD = [
  [30, 110], [70, 24], [96, 130], [126, 30], [168, 48], [224, 138], [262, 92], [286, 30], [300, 120], [40, 140], [176, 142], [212, 24],
];

export function StarsCover() {
  const points = PLOUGH.map((star) => `${star.x},${star.y}`).join(" ");
  return (
    <CoverFrame>
      {FIELD.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" fill={faint} />
      ))}
      <polyline points={`${points} 138,80`} stroke={line} />
      <path d="M198 76 L210 12" stroke={line} strokeDasharray="3 5" />
      {PLOUGH.map((star) => (
        <circle key={`${star.x}-${star.y}`} cx={star.x} cy={star.y} r="3" fill={chalk} />
      ))}
      <path d="M262 40 A20 20 0 1 0 276 74 A16 16 0 0 1 262 40 Z" fill={kit} />
      <path d="M0 176 C50 150 84 158 122 170 C164 182 206 146 252 156 C284 162 302 172 320 166 V200 H0 Z" stroke={line} fill="var(--color-studio-surface-2)" />
    </CoverFrame>
  );
}
