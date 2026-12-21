export type ChartTarget = "both" | "1" | "2";

/** Picks which chart(s) page mode and replay drive in a two-chart layout. */
export function ChartTargetToggle({ value, onChange }: { value: ChartTarget; onChange: (t: ChartTarget) => void }) {
  return (
    <span className="page-target" title="Which chart the page and replay controls drive">
      {(["1", "both", "2"] as const).map((t) => <button key={t} className={value === t ? "on" : ""} onClick={() => onChange(t)}>{t === "both" ? "Both" : `Chart ${t}`}</button>)}
    </span>
  );
}
