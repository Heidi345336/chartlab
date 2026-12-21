import { DatePicker } from "./DatePicker.js";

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
export function PageBar({ start, unit, bars, onUnit, onPrev, onNext, onDate, onExit, target, onTarget }: {
  target?: "both" | "1" | "2"; onTarget?: (t: "both" | "1" | "2") => void;
  start: number; unit: PageUnit; bars: number; onUnit: (u: PageUnit) => void; onPrev: () => void; onNext: () => void; onDate: (t: number) => void; onExit: () => void;
}) {
  return (
    <div className="page-bar">
      <b className="rp-title">PAGE</b>
      {target && onTarget && <span className="page-target" title="Which chart the page buttons move">
        {(["1", "both", "2"] as const).map((t) => <button key={t} className={target === t ? "on" : ""} onClick={() => onTarget(t)}>{t === "both" ? "Both" : `Chart ${t}`}</button>)}
      </span>}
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
