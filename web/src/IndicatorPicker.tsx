import { useEffect, useRef, useState } from "react";
import { CATALOG, type CatalogEntry } from "./indicatorCatalog.js";

/** Overlay window with a search box, like TradingView's indicator list. */
export function IndicatorPicker({ onPick, onClose }: { onPick: (e: CatalogEntry) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const term = q.trim().toLowerCase();
  const list = CATALOG.filter((e) => !term || `${e.name} ${e.short} ${e.description}`.toLowerCase().includes(term));

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="picker" onClick={(e) => e.stopPropagation()}>
        <div className="picker-head">
          <h3>Indicators</h3>
          <button className="x" onClick={onClose} title="Close">×</button>
        </div>
        <input ref={input} className="picker-search" placeholder="Search indicators…" value={q}
          onChange={(e) => { setQ(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, list.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
            if (e.key === "Enter" && list[active]) onPick(list[active]!);
            if (e.key === "Escape") onClose();
          }} />
        <div className="picker-list">
          {list.length === 0 && <div className="hint">No indicator matches “{q}”.</div>}
          {list.map((e, i) => (
            <button key={e.kind} className={`picker-item ${i === active ? "on" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => onPick(e)}>
              <b>{e.name} <span>{e.short}</span></b>
              <small>{e.description}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
