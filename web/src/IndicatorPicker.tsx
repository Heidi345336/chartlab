import { useEffect, useRef, useState } from "react";
import { CATALOG, type CatalogEntry } from "./indicatorCatalog.js";

/** Overlay window with a search box, like TradingView's indicator list. */
/** Picker entries that are not line indicators, e.g. a bot's entries drawn on the chart. */
export interface ExtraEntry { id: string; name: string; short: string; description: string }

export function IndicatorPicker({ onPick, onClose, extras = [], onPickExtra }: { onPick: (e: CatalogEntry) => void; onClose: () => void; extras?: ExtraEntry[]; onPickExtra?: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);

  const term = q.trim().toLowerCase();
  const list = CATALOG.filter((e) => !term || `${e.name} ${e.short} ${e.description}`.toLowerCase().includes(term));
  const shownExtras = extras.filter((e) => !term || `${e.name} ${e.short} ${e.description}`.toLowerCase().includes(term));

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
          {list.length === 0 && shownExtras.length === 0 && <div className="hint">No indicator matches “{q}”.</div>}
          {shownExtras.map((e) => (
            <button key={e.id} className="picker-item" onClick={() => onPickExtra?.(e.id)}>
              <b>{e.name} <span>{e.short}</span></b>
              <small>{e.description}</small>
            </button>
          ))}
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
