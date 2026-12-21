/** The one open/close button for every pane: a double chevron pointing the way the pane will move. */
export type Dir = "left" | "right" | "up" | "down";
const ROT: Record<Dir, number> = { right: 0, down: 90, left: 180, up: 270 };

export function PaneToggle(p: { dir: Dir; title: string; onClick: () => void; className?: string }) {
  return (
    <button className={`pane-toggle ${p.className ?? ""}`} title={p.title} aria-label={p.title} onClick={p.onClick}>
      <svg viewBox="0 0 24 24" style={{ transform: `rotate(${ROT[p.dir]}deg)` }}><path d="M6 6l6 6-6 6M13 6l6 6-6 6" /></svg>
    </button>
  );
}
