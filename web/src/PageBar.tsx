import { DatePicker } from "./DatePicker.js";
import { ChartTargetToggle, type ChartTarget } from "./ChartTarget.js";
import { useDrag } from "./useDrag.js";

/** First second of the page after the one starting at `start`. */
export const pageEndOf = (start: number, unit: PageUnit, bucket: (t: number, u: PageUnit) => number) => bucket(start + (unit === "MN1" ? 32 : unit === "W1" ? 7.5 : 1.5) * 86400, unit);

export type PageUnit = "D1" | "W1" | "MN1";
const NAMES: Record<PageUnit, string> = { D1: "Day", W1: "Week", MN1: "Month" };

const fmt = (t: number, unit: PageUnit) => {
  const d = new Date(t * 1000);
  if (unit === "MN1") return d.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  const s = d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  return unit === "W1" ? `Week of ${s}` : d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

/** Page mode controls: the chart shows only one day, week or month; step through them. */
export function PageBar({ start, unit, bars, onUnit, onPrev, onNext, onDate, onExit, target, onTarget, charts = 1 }: {
  target?: ChartTarget; onTarget?: (t: ChartTarget) => void; charts?: number;
  start: number; unit: PageUnit; bars: number; onUnit: (u: PageUnit) => void; onPrev: () => void; onNext: () => void; onDate: (t: number) => void; onExit: () => void;
}) {
  const { style, handle } = useDrag("chartlab.pageBarPos");
  return (
    <div className="page-bar" style={style}>
      <b {...handle} className="rp-title drag-handle">⠿ PAGE</b>
      {target && onTarget && <ChartTargetToggle value={target} onChange={onTarget} charts={charts} />}
      <select value={unit} onChange={(e) => onUnit(e.target.value as PageUnit)} title="How much to show at a time">
        {(Object.keys(NAMES) as PageUnit[]).map((u) => <option key={u} value={u}>{NAMES[u]}</option>)}
      </select>
      <button title={`Previous ${NAMES[unit].toLowerCase()} (←)`} onClick={onPrev}>‹</button>
      <span className="page-label">{fmt(start, unit)}</span>
      <button title={`Next ${NAMES[unit].toLowerCase()} (→)`} onClick={onNext}>›</button>
      <DatePicker value="" placeholder="Jump to" onChange={(v) => { if (v) onDate(Date.parse(`${v}T00:00:00Z`) / 1000); }} />
      <span className="rp-stats">{bars.toLocaleString()} bars</span>
      <button className="rp-exit" onClick={onExit}>Exit</button>
    </div>
  );
}
