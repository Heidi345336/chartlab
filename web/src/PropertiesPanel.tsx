import type { IndicatorSpec } from "@chartlab/contract";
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
      <div className="grid2">
        <label>Period<input type="number" min={1} max={1000} value={spec.period}
          onChange={(e) => { const v = Math.floor(Number(e.target.value)); if (v >= 1 && v <= 1000) onChange({ ...spec, period: v }); }} /></label>
        {spec.kind === "BB" && <label>Width (std devs)<input type="number" step={0.1} min={0.1} value={spec.mult ?? 2}
          onChange={(e) => { const v = Number(e.target.value); if (v > 0) onChange({ ...spec, mult: v }); }} /></label>}
        <label>Colour<input type="color" className="color-full" value={spec.color ?? "#f0b90b"} onChange={(e) => onChange({ ...spec, color: e.target.value })} /></label>
      </div>
      <button className="danger" onClick={onRemove}>Remove indicator</button>
    </div>
  );
}
