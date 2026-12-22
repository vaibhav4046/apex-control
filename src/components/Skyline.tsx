import { useId } from "react";
import type { TaskState } from "../lib/format";

export type Tower = { key: string; state: TaskState };

const GROUND = 200;
/** Depth of the wet street in front, which mirrors the towers. */
const STREET = 26;
const STEP = 76;
const COLUMNS = 4;

/** Small stable number from a text, so a tower keeps its shape on every screen. */
function seedOf(text: string): number {
  let hash = 2166136261;
  for (const letter of text) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  return hash >>> 0;
}
const pick = (seed: number, n: number) => ((Math.imul(seed ^ (n * 2654435761), 1597334677) >>> 0) % 1000) / 1000;

/**
 * The run as a city at night. Each tower is one worker and its windows are its
 * work: dark while it waits, teal while it works, amber when it is done.
 */
export function Skyline({ towers, label }: { towers: Tower[]; label: string }) {
  const width = Math.max(towers.length, 3) * STEP;
  const id = useId();
  const offset = (width - towers.length * STEP) / 2;
  return (
    <div className="skyline">
      <Horizon />
      <svg className="skyline-towers" viewBox={`0 0 ${width} ${GROUND + STREET}`} preserveAspectRatio="xMidYMax meet" role="img" aria-label={label}>
        <g id={id}>
          {towers.map((tower, i) => (
            <TowerShape key={tower.key} tower={tower} x={offset + i * STEP} />
          ))}
        </g>
        <use className="reflection" href={`#${id}`} transform={`translate(0 ${GROUND * 2}) scale(1 -1)`} aria-hidden="true" />
      </svg>
    </div>
  );
}

function TowerShape({ tower, x }: { tower: Tower; x: number }) {
  const seed = seedOf(tower.key);
  const floors = 7 + Math.floor(pick(seed, 1) * 5);
  const height = floors * 12 + 14;
  const top = GROUND - height;
  const setback = pick(seed, 2) > 0.5 ? 8 : 0;
  const mast = 10 + pick(seed, 3) * 16;
  return (
    <g className={`tower tower-${tower.state}`} transform={`translate(${x + 8} 0)`}>
      <path className="tower-mast" d={`M30 ${top - setback - mast}V${top - setback}`} />
      <path
        className="tower-body"
        d={`M0 ${GROUND}V${top}H${setback}V${top - setback}H${60 - setback}V${top}H60V${GROUND}`}
      />
      {Array.from({ length: floors * COLUMNS }, (_, i) => (
        <rect
          key={i}
          className={pick(seed, i + 9) > 0.3 ? "window" : "window window-off"}
          style={{ animationDelay: `${Math.floor(pick(seed, i + 77) * -2400)}ms` }}
          x={8 + (i % COLUMNS) * 12}
          y={top + 8 + Math.floor(i / COLUMNS) * 12}
          width="8"
          height="6"
        />
      ))}
      <rect className="tower-scan" x="0" y={top} width="60" height="2" />
      <circle className="tower-beacon" cx="30" cy={top - setback - mast} r="2.2" />
    </g>
  );
}

const FAR = Array.from({ length: 46 }, (_, i) => {
  const height = 40 + pick(71, i) * 120;
  return { x: i * 32 - 12, width: 22 + pick(33, i) * 26, height, lit: pick(5, i) > 0.45, dx: 5 + pick(9, i) * 10 };
});

/** Distant buildings. Decoration only. */
function Horizon() {
  return (
    <svg className="skyline-horizon" viewBox={`0 0 1440 ${GROUND + STREET}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      {FAR.map((b) => (
        <g key={b.x}>
          <rect className="far" x={b.x} y={200 - b.height} width={b.width} height={b.height} />
          {b.lit && <rect className="far-light" x={b.x + b.dx} y={214 - b.height} width="2" height="3" />}
          {b.lit && <rect className="far-light" x={b.x + b.dx + 6} y={232 - b.height} width="2" height="3" />}
        </g>
      ))}
      <rect className="street" x="0" y={GROUND} width="1440" height={STREET} />
    </svg>
  );
}
