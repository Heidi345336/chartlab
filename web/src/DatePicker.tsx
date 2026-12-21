import { useEffect, useRef, useState } from "react";

/** Dark calendar dropdown. value/onChange use "YYYY-MM-DD" (UTC dates), "" when empty. */
export function DatePicker({ value, onChange, placeholder = "Pick a date" }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const today = new Date();
  const sel = value ? new Date(`${value}T00:00:00Z`) : null;
  const [view, setView] = useState(() => ({ y: (sel ?? today).getUTCFullYear(), m: (sel ?? today).getUTCMonth() }));
  const [yearMode, setYearMode] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // Fixed position, clamped to the window, so no panel edge can cut the calendar off.
  const place = () => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const W = 268, H = 330, m = 8;
    const left = Math.max(m, Math.min(r.left, window.innerWidth - W - m));
    const below = r.bottom + 6, above = r.top - H - 6;
    const top = below + H <= window.innerHeight - m ? below : Math.max(m, above);
    setPos({ left, top });
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  const shift = (d: number) => setView(({ y, m }) => { const t = m + d; return { y: y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 }; });
  const pick = (y: number, m: number, d: number) => {
    onChange(`${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
    setOpen(false);
  };

  // Monday-first grid with leading/trailing days from the neighbouring months.
  const first = new Date(Date.UTC(view.y, view.m, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const cells: { y: number; m: number; d: number; out: boolean }[] = [];
  for (let i = lead; i > 0; i--) { const dt = new Date(Date.UTC(view.y, view.m, 1 - i)); cells.push({ y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate(), out: true }); }
  for (let d = 1; d <= days; d++) cells.push({ y: view.y, m: view.m, d, out: false });
  while (cells.length < 42) { const dt = new Date(Date.UTC(view.y, view.m, cells.length - lead + 1)); cells.push({ y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate(), out: true }); }

  const isSel = (c: { y: number; m: number; d: number }) => !!sel && sel.getUTCFullYear() === c.y && sel.getUTCMonth() === c.m && sel.getUTCDate() === c.d;
  const isToday = (c: { y: number; m: number; d: number }) => today.getFullYear() === c.y && today.getMonth() === c.m && today.getDate() === c.d;
  const monthName = first.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });

  return (
    <div className="dp" ref={box}>
      <button type="button" className={`dp-input ${value ? "" : "dp-empty"}`} onClick={() => { if (sel) setView({ y: sel.getUTCFullYear(), m: sel.getUTCMonth() }); setYearMode(false); if (!open) place(); setOpen(!open); }}>
        <span>{value ? sel!.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : placeholder}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
      </button>
      {open && (
        <div className="dp-pop" style={pos ? { position: "fixed", left: pos.left, top: pos.top, right: "auto", bottom: "auto" } : undefined}>
          <div className="dp-head">
            <button type="button" className="dp-nav" title={yearMode ? "Previous years" : "Previous month"} onClick={() => (yearMode ? setView((v) => ({ ...v, y: v.y - 12 })) : shift(-1))}>‹</button>
            <button type="button" className="dp-title" onClick={() => setYearMode(!yearMode)} title="Choose a year">{yearMode ? `${view.y - 6} – ${view.y + 5}` : `${monthName} ${view.y}`}</button>
            <button type="button" className="dp-nav" title={yearMode ? "Next years" : "Next month"} onClick={() => (yearMode ? setView((v) => ({ ...v, y: v.y + 12 })) : shift(1))}>›</button>
          </div>
          {yearMode ? (
            <div className="dp-years">
              {Array.from({ length: 12 }, (_, i) => view.y - 6 + i).map((y) => (
                <button type="button" key={y} className={y === view.y ? "on" : ""} onClick={() => { setView((v) => ({ ...v, y })); setYearMode(false); }}>{y}</button>
              ))}
            </div>
          ) : (
            <div className="dp-grid">
              {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <span key={d} className="dp-dow">{d}</span>)}
              {cells.map((c) => (
                <button type="button" key={`${c.y}-${c.m}-${c.d}`} className={`dp-day ${c.out ? "out" : ""} ${isSel(c) ? "sel" : ""} ${isToday(c) ? "today" : ""}`} onClick={() => pick(c.y, c.m, c.d)}>{c.d}</button>
              ))}
            </div>
          )}
          <div className="dp-foot">
            <button type="button" onClick={() => { onChange(""); setOpen(false); }}>Clear</button>
            <button type="button" onClick={() => pick(today.getFullYear(), today.getMonth(), today.getDate())}>Today</button>
          </div>
        </div>
      )}
    </div>
  );
}
