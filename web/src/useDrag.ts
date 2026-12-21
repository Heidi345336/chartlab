import { useCallback, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

interface Offset { dx: number; dy: number }

const read = (key: string): Offset => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null") as unknown;
    if (v && typeof v === "object" && "dx" in v && "dy" in v && typeof v.dx === "number" && typeof v.dy === "number") return { dx: v.dx, dy: v.dy };
  } catch { /* no saved position */ }
  return { dx: 0, dy: 0 };
};

/**
 * Lets a floating bar be dragged by a handle. The offset from its normal place is remembered (localStorage `key`).
 * Double-clicking the handle puts the bar back where it started.
 */
export function useDrag(key: string) {
  const [off, setOff] = useState<Offset>(() => read(key));
  const drag = useRef<{ x: number; y: number; start: Offset } | null>(null);
  const save = (o: Offset) => { try { localStorage.setItem(key, JSON.stringify(o)); } catch { /* storage full or blocked */ } };

  const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: off };
  }, [off]);
  const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    setOff({ dx: d.start.dx + e.clientX - d.x, dy: d.start.dy + e.clientY - d.y });
  }, []);
  const onPointerUp = useCallback((e: ReactPointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setOff((o) => { save(o); return o; });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onDoubleClick = useCallback(() => { const z = { dx: 0, dy: 0 }; setOff(z); save(z); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const style: CSSProperties = { translate: `${off.dx}px ${off.dy}px` };
  const handle = { onPointerDown, onPointerMove, onPointerUp, onDoubleClick, className: "drag-handle", title: "Drag to move · double-click to put it back" };
  return { style, handle };
}
