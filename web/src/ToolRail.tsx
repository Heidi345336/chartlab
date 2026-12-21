import type { IndicatorSpec } from "@chartlab/contract";
import { label } from "./indicatorCatalog.js";

export type Tool = "cursor" | "hline" | "trend" | "long" | "short" | "replay";

export const TOOLS: { id: Tool; name: string; key: string; help: string; icon: JSX.Element }[] = [
  { id: "cursor", name: "Cursor", key: "V", help: "Move and zoom the chart", icon: <path d="M5 3l14 8-6 2-2 6z" /> },
  { id: "hline", name: "Horizontal line", key: "H", help: "Click a price to draw a level", icon: <><path d="M3 12h18" /><circle cx="12" cy="12" r="2" /></> },
  { id: "long", name: "Long position", key: "L", help: "Click the entry; drag the stop, target and width", icon: <><path d="M4 5h16v6H4z" fill="none" /><path d="M4 13h16v6H4z" fill="none" /><path d="M8 8h3" /><text x="12.5" y="10.5" fontSize="7" stroke="none" fill="currentColor">L</text></> },
  { id: "short", name: "Short position", key: "S", help: "Click the entry; drag the stop, target and width", icon: <><path d="M4 5h16v6H4z" fill="none" /><path d="M4 13h16v6H4z" fill="none" /><text x="12.5" y="18.5" fontSize="7" stroke="none" fill="currentColor">S</text></> },
  { id: "trend", name: "Trend line", key: "T", help: "Click a start point, then an end point", icon: <><path d="M4 19L20 5" /><circle cx="4" cy="19" r="2" /><circle cx="20" cy="5" r="2" /></> },
];

interface Props {
  tool: Tool; onTool: (t: Tool) => void; onClearDrawings: () => void; onUndo: () => void; drawings: number;
  specs: IndicatorSpec[]; selectedId: string | null; onSelect: (id: string) => void; onToggleHidden: (id: string) => void; hidden: Set<string>;
  expanded: boolean; onToggleExpanded: () => void;
  showNews: boolean; onToggleNews: () => void;
}

/** Button with a label tooltip that appears beside the menu when it's collapsed. */
function RailButton({ on, disabled, tip, sub, shortcut, onClick, children }: {
  on?: boolean; disabled?: boolean; tip: string; sub?: string; shortcut?: string; onClick: () => void; children: React.ReactNode;
}) {
  return (
    <button className={`rail-btn ${on ? "on" : ""}`} disabled={disabled} aria-label={tip} onClick={onClick}>
      {children}
      {shortcut && <kbd className="rail-key">{shortcut}</kbd>}
      <span className="rail-tip" role="tooltip"><b>{tip}{shortcut && <kbd>{shortcut}</kbd>}</b>{sub && <small>{sub}</small>}</span>
    </button>
  );
}

/** Left-hand menu, Power BI style: collapses to icons, expands to labels. */
export function ToolRail(p: Props) {
  return (
    <nav className={`rail ${p.expanded ? "wide" : ""}`}>
      <RailButton tip={p.expanded ? "Collapse menu" : "Expand menu"} sub="Show or hide the labels" onClick={p.onToggleExpanded}>
        <svg viewBox="0 0 24 24" style={{ transform: `rotate(${p.expanded ? 180 : 0}deg)` }}><path d="M6 6l6 6-6 6M13 6l6 6-6 6" /></svg><span>Collapse</span>
      </RailButton>
      <div className="rail-sec">Tools</div>
      {TOOLS.map((t) => (
        <RailButton key={t.id} on={p.tool === t.id} tip={t.name} sub={t.help} shortcut={t.key} onClick={() => p.onTool(t.id)}>
          <svg viewBox="0 0 24 24">{t.icon}</svg><span>{t.name}</span>
        </RailButton>
      ))}
      <RailButton tip="Undo last drawing" sub={p.drawings ? `${p.drawings} on this chart` : "Nothing to undo"} shortcut="Ctrl+Z" disabled={p.drawings === 0} onClick={p.onUndo}>
        <svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 010 12h-3" /></svg><span>Undo drawing</span>
      </RailButton>
      <RailButton tip="Clear all drawings" sub={p.drawings ? `Removes ${p.drawings} drawing${p.drawings > 1 ? "s" : ""}` : "No drawings yet"} disabled={p.drawings === 0} onClick={p.onClearDrawings}>
        <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg><span>Clear drawings</span>
      </RailButton>
      <div className="rail-sec">Events</div>
      <RailButton on={p.showNews} tip={p.showNews ? "Hide news" : "Show news"} sub="High-impact news along the bottom" shortcut="N" onClick={p.onToggleNews}>
        <svg viewBox="0 0 24 24"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.5" /></svg><span>News</span>
      </RailButton>
      <div className="rail-sec">Indicators</div>
      {p.specs.length === 0 && p.expanded && <div className="rail-empty">None yet</div>}
      {p.specs.map((s) => (
        <div key={s.id} className={`rail-ind ${p.selectedId === s.id ? "on" : ""}`}>
          <RailButton tip={label(s)} sub={p.hidden.has(s.id) ? "Hidden. Click to edit" : "Click to edit its settings"} onClick={() => p.onSelect(s.id)}>
            <span className="swatch" style={{ background: s.color, opacity: p.hidden.has(s.id) ? 0.3 : 1 }} /><span>{label(s)}</span>
          </RailButton>
          {p.expanded && <button className="eye" title={p.hidden.has(s.id) ? "Show" : "Hide"} onClick={() => p.onToggleHidden(s.id)}>{p.hidden.has(s.id) ? "○" : "●"}</button>}
        </div>
      ))}
    </nav>
  );
}
