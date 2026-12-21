import type { IndicatorSpec } from "@chartlab/contract";
import { label } from "./indicatorCatalog.js";

export type Tool = "cursor" | "hline" | "trend";

const TOOLS: { id: Tool; name: string; icon: JSX.Element }[] = [
  { id: "cursor", name: "Cursor", icon: <path d="M5 3l14 8-6 2-2 6z" /> },
  { id: "hline", name: "Horizontal line", icon: <><path d="M3 12h18" /><circle cx="12" cy="12" r="2" /></> },
  { id: "trend", name: "Trend line", icon: <><path d="M4 19L20 5" /><circle cx="4" cy="19" r="2" /><circle cx="20" cy="5" r="2" /></> },
];

interface Props {
  tool: Tool; onTool: (t: Tool) => void; onClearDrawings: () => void; drawings: number;
  specs: IndicatorSpec[]; selectedId: string | null; onSelect: (id: string) => void; onToggleHidden: (id: string) => void; hidden: Set<string>;
  expanded: boolean; onToggleExpanded: () => void;
  showNews: boolean; onToggleNews: () => void;
}

/** Left-hand menu, Power BI style: collapses to icons, expands to labels. */
export function ToolRail(p: Props) {
  return (
    <nav className={`rail ${p.expanded ? "wide" : ""}`}>
      <button className="rail-btn" title={p.expanded ? "Collapse menu" : "Expand menu"} onClick={p.onToggleExpanded}>
        <svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16" /></svg><span>Menu</span>
      </button>
      <div className="rail-sec">Tools</div>
      {TOOLS.map((t) => (
        <button key={t.id} className={`rail-btn ${p.tool === t.id ? "on" : ""}`} title={t.name} onClick={() => p.onTool(t.id)}>
          <svg viewBox="0 0 24 24">{t.icon}</svg><span>{t.name}</span>
        </button>
      ))}
      <button className="rail-btn" title="Remove all drawings" disabled={p.drawings === 0} onClick={p.onClearDrawings}>
        <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg><span>Clear drawings</span>
      </button>
      <div className="rail-sec">Events</div>
      <button className={`rail-btn ${p.showNews ? "on" : ""}`} title={p.showNews ? "Hide news" : "Show news"} onClick={p.onToggleNews}>
        <svg viewBox="0 0 24 24"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.5" /></svg><span>News</span>
      </button>
      <div className="rail-sec">Indicators</div>
      {p.specs.length === 0 && p.expanded && <div className="rail-empty">None yet</div>}
      {p.specs.map((s) => (
        <div key={s.id} className={`rail-ind ${p.selectedId === s.id ? "on" : ""}`} title={`${label(s)}: click for settings`}>
          <button className="rail-btn" onClick={() => p.onSelect(s.id)}>
            <span className="swatch" style={{ background: s.color, opacity: p.hidden.has(s.id) ? 0.3 : 1 }} /><span>{label(s)}</span>
          </button>
          {p.expanded && <button className="eye" title={p.hidden.has(s.id) ? "Show" : "Hide"} onClick={() => p.onToggleHidden(s.id)}>{p.hidden.has(s.id) ? "○" : "●"}</button>}
        </div>
      ))}
    </nav>
  );
}
