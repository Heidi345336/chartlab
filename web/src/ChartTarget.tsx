export type ChartTarget = "all" | "1" | "2" | "3" | "4";

/** True when the page and replay controls drive chart `n` (1 = the main chart). */
export const drives = (target: ChartTarget, n: number) => target === "all" || target === String(n);

/** Picks which chart(s) page mode and replay drive when two to four charts are shown. */
export function ChartTargetToggle({ value, onChange, charts }: { value: ChartTarget; onChange: (t: ChartTarget) => void; charts: number }) {
  const opts: ChartTarget[] = ["all", ...(["1", "2", "3", "4"] as const).slice(0, charts)];
  return (
    <span className="page-target" title="Which charts the page and replay controls drive">
      {opts.map((t) => <button key={t} className={value === t ? "on" : ""} onClick={() => onChange(t)}>{t === "all" ? "All" : `Chart ${t}`}</button>)}
    </span>
  );
}
