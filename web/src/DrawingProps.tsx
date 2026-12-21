import { drawingName, type Drawing, type LineStyleName } from "./drawings.js";

const COLORS = ["#e6eef6", "#f0b90b", "#2962ff", "#26a69a", "#ef5350", "#ab47bc", "#ff9800"];

/** Right-hand settings for the selected drawing. */
export function DrawingProps({ d, onChange, onDelete }: { d: Drawing; onChange: (d: Drawing) => void; onDelete: () => void }) {
  return (
    <div className="panel">
      <h3>Properties</h3>
      <div className="prop-title"><span className="swatch" style={{ background: d.color }} />{drawingName(d)}</div>
      <p className="hint">{d.type === "position" ? "Drag inside the box to move it. Drag the green, red or white line to change the target, stop or entry, and the right edge to change the width. Delete key removes it." : "Drag the line to move it, drag a round handle to reshape it. Delete key removes it."}</p>
      <label>Colour</label>
      <div className="color-row">
        {COLORS.map((c) => <button key={c} className={`color-dot ${c === d.color ? "on" : ""}`} style={{ background: c }} onClick={() => onChange({ ...d, color: c })} aria-label={c} />)}
        <input type="color" value={d.color} onChange={(e) => onChange({ ...d, color: e.target.value })} />
      </div>
      <div className="grid2">
        <div><label>Width</label>
          <select value={d.width} onChange={(e) => onChange({ ...d, width: Number(e.target.value) })}>
            {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
          </select></div>
        <div><label>Style</label>
          <select value={d.style} onChange={(e) => onChange({ ...d, style: e.target.value as LineStyleName })}>
            <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option>
          </select></div>
      </div>
      {d.type === "position" && (() => {
        const num = (v: string, f: (n: number) => void) => { const n = Number(v); if (Number.isFinite(n)) f(n); };
        const risk = Math.abs(d.entry.price - d.sl), rr = risk > 0 ? Math.abs(d.tp - d.entry.price) / risk : 0;
        return <>
          <div className="grid2">
            <label>Entry<input type="number" step="any" value={Number(d.entry.price.toPrecision(7))} onChange={(e) => num(e.target.value, (n) => onChange({ ...d, entry: { ...d.entry, price: n } }))} /></label>
            <label>R:R<input type="number" step="0.1" min={0.1} value={Number(rr.toFixed(2))} onChange={(e) => num(e.target.value, (n) => onChange({ ...d, tp: d.entry.price + (d.side === "long" ? 1 : -1) * risk * n }))} /></label>
            <label>Stop<input type="number" step="any" value={Number(d.sl.toPrecision(7))} onChange={(e) => num(e.target.value, (n) => onChange({ ...d, sl: n }))} /></label>
            <label>Target<input type="number" step="any" value={Number(d.tp.toPrecision(7))} onChange={(e) => num(e.target.value, (n) => onChange({ ...d, tp: n }))} /></label>
          </div>
          <button onClick={() => onChange({ ...d, side: d.side === "long" ? "short" : "long", sl: d.tp, tp: d.sl })}>Flip to {d.side === "long" ? "short" : "long"}</button>
        </>;
      })()}
      {d.type === "hline" && <><label>Price</label>
        <input type="number" step="any" value={d.price} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange({ ...d, price: v }); }} /></>}
      <button className="danger" onClick={onDelete}>Delete drawing</button>
    </div>
  );
}
