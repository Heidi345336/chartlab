import { useState } from "react";
import type { IndicatorKind, IndicatorSpec } from "@chartlab/contract";

const KINDS: { kind: IndicatorKind; label: string; period: number }[] = [
  { kind: "EMA", label: "EMA", period: 20 },
  { kind: "SMA", label: "SMA", period: 50 },
  { kind: "BB", label: "Bollinger Bands", period: 20 },
  { kind: "RSI", label: "RSI", period: 14 },
  { kind: "ATR", label: "ATR", period: 14 },
];
const COLORS = ["#f0b90b", "#4f8cff", "#e040fb", "#00bcd4", "#ff9800", "#8bc34a"];

export function IndicatorPanel({ specs, onChange }: { specs: IndicatorSpec[]; onChange: (s: IndicatorSpec[]) => void }) {
  const [kind, setKind] = useState<IndicatorKind>("EMA");
  const update = (id: string, patch: Partial<IndicatorSpec>) => onChange(specs.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  return (
    <div className="panel">
      <h3>Indicators</h3>
      {specs.map((s) => (
        <div key={s.id} className="ind-row">
          <input type="color" value={s.color ?? "#f0b90b"} onChange={(e) => update(s.id, { color: e.target.value })} />
          <span className="ind-kind">{s.kind}</span>
          <input type="number" min={1} max={1000} value={s.period} title="Period"
            onChange={(e) => { const v = Math.floor(Number(e.target.value)); if (v >= 1 && v <= 1000) update(s.id, { period: v }); }} />
          {s.kind === "BB" && <input type="number" step={0.1} min={0.1} value={s.mult ?? 2} title="Width (std devs)"
            onChange={(e) => { const v = Number(e.target.value); if (v > 0) update(s.id, { mult: v }); }} />}
          <button className="x" title="Remove" onClick={() => onChange(specs.filter((x) => x.id !== s.id))}>×</button>
        </div>
      ))}
      <div className="ind-add">
        <select value={kind} onChange={(e) => setKind(e.target.value as IndicatorKind)}>
          {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
        </select>
        <button onClick={() => {
          const def = KINDS.find((k) => k.kind === kind)!;
          onChange([...specs, { id: `${kind}-${Date.now()}`, kind, period: def.period, color: COLORS[specs.length % COLORS.length]!, ...(kind === "BB" ? { mult: 2 } : {}) }]);
        }}>Add</button>
      </div>
    </div>
  );
}
