import { chalk, CoverFrame, faint, kit, line } from "./CoverFrame";

const WAVES = [112, 132, 152, 172, 192];

/** A swimmer's head and arm in rows of sea, with a marker buoy. */
export function SwimCover() {
  return (
    <CoverFrame>
      <path d="M0 74 C40 58 78 60 112 70 C150 52 190 50 226 66 C262 60 296 62 320 70" stroke={faint} />
      <path d="M0 92 H320" stroke={line} />
      {WAVES.map((y, row) => {
        const start = row % 2 === 0 ? -40 : -60;
        return (
          <path
            key={y}
            d={`M${start} ${y} q10 -9 20 0 t20 0 ${"t20 0 ".repeat(18)}`}
            stroke={row === 1 ? chalk : line}
            strokeWidth={row === 1 ? 1.6 : 1}
          />
        );
      })}
      <circle cx="134" cy="118" r="10" fill={chalk} />
      <path d="M146 126 C154 100 170 98 184 124" stroke={chalk} strokeWidth="6" strokeLinecap="round" />
      <g className="cover-pulse">
        <path d="M244 128 L252 92 H264 L272 128 Z" fill={kit} />
        <path d="M258 92 V78" stroke={kit} strokeWidth="2" />
      </g>
    </CoverFrame>
  );
}
