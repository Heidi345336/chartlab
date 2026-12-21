import { LEVEL_CODES, type IndicatorSpec, type LevelCode, type Timeframe } from "@chartlab/contract";
import { CATALOG } from "./indicatorCatalog.js";

/** Right-hand settings for the selected indicator. */
export function PropertiesPanel({ spec, onChange, onRemove }: { spec: IndicatorSpec | null; onChange: (s: IndicatorSpec) => void; onRemove: () => void }) {
  if (!spec) {
    return <div className="panel"><h3>Properties</h3><p className="hint">Select an indicator on the left to change its settings, or add one with <b>Indicators</b> at the top.</p></div>;
  }
  const info = CATALOG.find((c) => c.kind === spec.kind);
  return (
    <div className="panel">
      <h3>Properties</h3>
      <div className="prop-title"><span className="swatch" style={{ background: spec.color }} />{info?.name ?? spec.kind}</div>
      {info && <p className="hint">{info.description}</p>}
      {spec.kind === "LEVELS" ? <Levels spec={spec} onChange={onChange} /> : <div className="grid2">
        <label>Period<input type="number" min={1} max={1000} value={spec.period}
          onChange={(e) => { const v = Math.floor(Number(e.target.value)); if (v >= 1 && v <= 1000) onChange({ ...spec, period: v }); }} /></label>
        {spec.kind === "BB" && <label>Width (std devs)<input type="number" step={0.1} min={0.1} value={spec.mult ?? 2}
          onChange={(e) => { const v = Number(e.target.value); if (v > 0) onChange({ ...spec, mult: v }); }} /></label>}
        <label>Colour<input type="color" className="color-full" value={spec.color ?? "#f0b90b"} onChange={(e) => onChange({ ...spec, color: e.target.value })} /></label>
      </div>}
      <button className="danger" onClick={onRemove}>Remove indicator</button>
    </div>
  );
}

const F = ["O", "H", "L", "C"] as const;
const FN: Record<string, string> = { O: "Open", H: "High", L: "Low", C: "Close" };

/** Candle levels: pick the timeframe and which of the 8 lines show. */
function Levels({ spec, onChange }: { spec: IndicatorSpec; onChange: (s: IndicatorSpec) => void }) {
  const on = new Set<LevelCode>(spec.levels ?? []);
  const set = (codes: LevelCode[]) => onChange({ ...spec, levels: LEVEL_CODES.filter((c) => codes.includes(c)) });
  const toggle = (c: LevelCode) => { const n = new Set(on); if (n.has(c)) n.delete(c); else n.add(c); set([...n]); };
  const row = (p: "p" | "c") => {
    const codes = F.map((f) => `${p}${f}` as LevelCode);
    const all = codes.every((c) => on.has(c));
    return (
      <div className="lv-row">
        <label className="check lv-head"><input type="checkbox" checked={all} onChange={() => set(all ? [...on].filter((c) => !codes.includes(c)) : [...on, ...codes])} /> {p === "p" ? "Previous candle" : "Current candle"}</label>
        <div className="lv-boxes">
          {codes.map((c) => <label key={c} className={`lv-box ${on.has(c) ? "on" : ""} lv-${c[1]}`}><input type="checkbox" checked={on.has(c)} onChange={() => toggle(c)} />{FN[c[1]!]}</label>)}
        </div>
      </div>
    );
  };
  return (
    <>
      <label>Candle timeframe
        <select value={spec.levelsTf ?? "D1"} onChange={(e) => onChange({ ...spec, levelsTf: e.target.value as Timeframe })}>
          {(["M15", "M30", "H1", "H4", "D1", "W1", "MN1"] as Timeframe[]).map((t) => <option key={t} value={t}>{t}</option>)}
        </select></label>
      {row("p")}
      {row("c")}
      <div className="bot-actions">
        <button onClick={() => set([...LEVEL_CODES])}>Show all</button>
        <button onClick={() => set([])}>Hide all</button>
      </div>
      <p className="hint">Previous candle lines are dashed, current candle lines are solid. Green high, red low, grey open, yellow close.</p>
    </>
  );
}
