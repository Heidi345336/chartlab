import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, Logical } from "lightweight-charts";
import type { Candle } from "@chartlab/contract";
import type { Tool } from "./ToolRail.js";
import { DRAW_COLOR, dashArray, newId, type Drawing, type Point } from "./drawings.js";

interface Props {
  chart: IChartApi | null;
  series: ISeriesApi<"Candlestick"> | null;
  candles: Candle[];
  barSeconds: number;
  tool: Tool;
  drawings: Drawing[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onCreate: (d: Drawing) => void;
  onChange: (d: Drawing) => void;
  orderLines?: OrderLine[];
  onOrderLine?: (id: string, price: number) => void;
  /** Replay pick mode: the clicked bar's time. */
  onReplayPick?: (time: number) => void;
  /** Bot trades shown as plain lines (entry, stop, target) from entry to exit. Not selectable. */
  tradeLines?: TradeLine[];
}

export interface TradeLine { id: number; from: number; to: number; entry: number; sl: number; tp: number | null }

export interface OrderLine { id: string; price: number; color: string; label: string; draggable: boolean }

type Drag =
  | { kind: "body"; id: string; startX: number; startY: number; orig: Drawing }
  | { kind: "handle"; id: string; end: "a" | "b" | "sl" | "tp" | "w" | "new" | "entry"; orig: Drawing; sx?: number; sy?: number }
  | { kind: "order"; id: string };

/**
 * SVG layer over the price pane. Lines are objects: click to select (handles appear), drag the line or a handle
 * to move it, Delete to remove. Times map to bar positions, so a line stays put when you zoom or scroll.
 */
export function DrawingLayer({ chart, series, candles, barSeconds, tool, drawings, selectedId, onSelect, onCreate, onChange, orderLines = [], onOrderLine, onReplayPick, tradeLines = [] }: Props) {
  const [, setFrame] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pending, setPending] = useState<Point | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
  const moveRef = useRef<(x: number, y: number) => void>(() => {});
  const [hoverId, setHoverId] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const downAt = useRef<{ x: number; y: number } | null>(null);

  // Redraw whenever the chart's view changes (scroll, zoom, price scale, resize). Cheap check every frame.
  useEffect(() => {
    if (!chart || !series) return;
    let last = "", raf = 0;
    const tick = () => {
      const r = chart.timeScale().getVisibleLogicalRange();
      const p = chart.priceScale("right").getVisibleRange();
      const ps = chart.paneSize(0);
      const key = `${r?.from},${r?.to},${p?.from},${p?.to},${ps.width},${ps.height}`;
      if (key !== last) { last = key; setSize({ w: ps.width, h: ps.height }); setFrame((f) => f + 1); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [chart, series]);

  useEffect(() => { setPending(null); setHover(null); }, [tool]);

  if (!chart || !series || candles.length === 0) return null;
  const ts = chart.timeScale();

  /** Time -> x, interpolating between bars and extrapolating past the ends. */
  const timeToX = (t: number): number => {
    let lo = 0, hi = candles.length - 1;
    if (t <= candles[0]!.time) return ts.logicalToCoordinate(((t - candles[0]!.time) / barSeconds) as Logical) ?? -1e6;
    if (t >= candles[hi]!.time) return ts.logicalToCoordinate((hi + (t - candles[hi]!.time) / barSeconds) as Logical) ?? 1e6;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (candles[m]!.time <= t) lo = m; else hi = m; }
    const frac = (t - candles[lo]!.time) / (candles[hi]!.time - candles[lo]!.time);
    return ts.logicalToCoordinate((lo + frac) as Logical) ?? -1e6;
  };
  /** x -> time (snapped to whole bars, like TradingView). */
  const xToTime = (x: number): number => {
    const l = Math.round(ts.coordinateToLogical(x) ?? 0);
    const last = candles.length - 1;
    if (l < 0) return candles[0]!.time + l * barSeconds;
    if (l > last) return candles[last]!.time + (l - last) * barSeconds;
    return candles[l]!.time;
  };
  const priceToY = (p: number) => series.priceToCoordinate(p) ?? -1e6;
  const yToPrice = (y: number) => series.coordinateToPrice(y) ?? 0;
  const local = (e: React.PointerEvent) => { const r = svg.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const pointAt = (x: number, y: number): Point => ({ time: xToTime(x), price: yToPrice(y) });

  // ---- creating ----
  const createDown = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    downAt.current = { x, y };
    svg.current?.setPointerCapture(e.pointerId);
    if (tool === "long" || tool === "short") {
      const entry = { ...pointAt(x, y) }; entry.price = snap(entry.price);
      let idx = candles.findIndex((c) => c.time >= entry.time); if (idx < 0) idx = candles.length - 1;
      const from = Math.max(0, idx - 14); let sum = 0;
      for (let i = from; i <= idx; i++) sum += candles[i]!.high - candles[i]!.low;
      const risk = (sum / (idx - from + 1)) * 1.5 || entry.price * 0.002;
      const sg = tool === "long" ? 1 : -1;
      const pos: Drawing = { id: newId(), color: DRAW_COLOR, width: 2, style: "solid", type: "position", side: tool, entry, sl: snap(entry.price - sg * risk), tp: snap(entry.price + sg * risk * 2), end: entry.time + 30 * barSeconds };
      onCreate(pos);
      downAt.current = null;
      drag.current = { kind: "handle", id: pos.id, end: "new", orig: pos, sx: x, sy: y };
      beginDrag();
      return;
    }
    if (tool === "hline" || tool === "replay") return;
    if (!pending) setPending(pointAt(x, y));
  };
  const createUp = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    const d = downAt.current;
    downAt.current = null;
    if (tool === "replay") { if (!d || Math.hypot(x - d.x, y - d.y) < 6) onReplayPick?.(xToTime(x)); return; }
    const base = { id: newId(), color: DRAW_COLOR, width: 2, style: "solid" as const };
    if (tool === "hline") { onCreate({ ...base, type: "hline", price: yToPrice(y) }); return; }
    if (tool === "long" || tool === "short") {
      // Default stop: 1.5x the average range of the 14 bars before the click; target 2R; 30 bars wide.
      const entry = pointAt(x, y);
      let idx = candles.findIndex((c) => c.time >= entry.time); if (idx < 0) idx = candles.length - 1;
      const from = Math.max(0, idx - 14); let sum = 0;
      for (let i = from; i <= idx; i++) sum += candles[i]!.high - candles[i]!.low;
      const risk = (sum / (idx - from + 1)) * 1.5 || entry.price * 0.002;
      const s = tool === "long" ? 1 : -1;
      onCreate({ ...base, type: "position", side: tool, entry, sl: entry.price - s * risk, tp: entry.price + s * risk * 2, end: entry.time + 30 * barSeconds });
      return;
    }
    if (!pending) return;
    const moved = d && Math.hypot(x - d.x, y - d.y) > 6;
    const startPx = { x: timeToX(pending.time), y: priceToY(pending.price) };
    // Finish on release after a drag, or on a second click away from the start.
    if (moved || Math.hypot(x - startPx.x, y - startPx.y) > 6) {
      const b = pointAt(x, y);
      if (b.time !== pending.time || b.price !== pending.price) onCreate({ ...base, type: "trend", a: pending, b });
      setPending(null);
    }
  };

  // ---- moving ----
  const startBody = (e: React.PointerEvent, dr: Drawing) => {
    e.stopPropagation(); e.preventDefault();
    onSelect(dr.id);
    const { x, y } = local(e);
    drag.current = { kind: "body", id: dr.id, startX: x, startY: y, orig: dr };
    beginDrag();
  };
  const startHandle = (e: React.PointerEvent, dr: Drawing, end: "a" | "b" | "sl" | "tp" | "w" | "entry") => {
    e.stopPropagation(); e.preventDefault();
    drag.current = { kind: "handle", id: dr.id, end, orig: dr };
    beginDrag();
  };
  const onMove = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    if (drag.current) return; // the window listener drives drags
    onMoveXY(x, y);
  };
  const onMoveXY = (x: number, y: number) => {
    if ((tool === "trend" && pending) || tool === "replay") setHover(pointAt(x, y));
    const g = drag.current;
    if (!g) return;
    if (g.kind === "order") { onOrderLine?.(g.id, yToPrice(y)); return; }
    const o = g.orig;
    if (g.kind === "handle" && o.type === "position") {
      const p = snap(yToPrice(y));
      if (g.end === "entry") { onChange({ ...o, entry: { ...o.entry, price: p } }); return; }
      if (g.end === "sl") onChange({ ...o, sl: p });
      else if (g.end === "tp") onChange({ ...o, tp: p });
      else if (g.end === "w") { const t = xToTime(x); if (t > o.entry.time) onChange({ ...o, end: t }); }
      else if (g.end === "new") {
        if (Math.hypot(x - (g.sx ?? x), y - (g.sy ?? y)) < 6) return;
        const sg = o.side === "long" ? 1 : -1;
        const risk = Math.max(Math.abs(o.entry.price - snap(yToPrice(y))), 1e-9);
        const t = xToTime(x);
        onChange({ ...o, sl: snap(o.entry.price - sg * risk), tp: snap(o.entry.price + sg * risk * 2), end: t > o.entry.time + 2 * barSeconds ? t : o.entry.time + 30 * barSeconds });
      }
      return;
    }
    if (g.kind === "handle" && o.type === "trend") onChange({ ...o, [g.end]: pointAt(x, y) });
    else if (g.kind === "handle" && o.type === "hline") onChange({ ...o, price: yToPrice(y) });
    else if (g.kind === "body") {
      const dx = x - g.startX, dy = y - g.startY;
      if (o.type === "hline") onChange({ ...o, price: yToPrice(priceToY(o.price) + dy) });
      else if (o.type === "position") {
        const dp = yToPrice(priceToY(o.entry.price) + dy) - o.entry.price;
        const t = xToTime(timeToX(o.entry.time) + dx);
        onChange({ ...o, entry: { time: t, price: snap(o.entry.price + dp) }, sl: snap(o.sl + dp), tp: snap(o.tp + dp), end: o.end + (t - o.entry.time) });
      }
      else {
        const mv = (p: Point): Point => ({ time: xToTime(timeToX(p.time) + dx), price: yToPrice(priceToY(p.price) + dy) });
        onChange({ ...o, a: mv(o.a), b: mv(o.b) });
      }
    }
  };
  // While a drawing is held, follow the mouse on the whole window (one update per frame), so the grab never drops.
  moveRef.current = (x, y) => onMoveXY(x, y);
  function beginDrag() {
    let raf = 0, lx = 0, ly = 0;
    const mv = (ev: PointerEvent) => {
      const r = svg.current?.getBoundingClientRect(); if (!r) return;
      lx = ev.clientX - r.left; ly = ev.clientY - r.top;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; moveRef.current(lx, ly); });
    };
    const up = () => { if (raf) cancelAnimationFrame(raf); drag.current = null; window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); window.removeEventListener("blur", up); window.removeEventListener("mouseup", up); window.removeEventListener("dragend", up); document.body.classList.remove("dragging-drawing"); };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    const noDnd = (ev: Event) => ev.preventDefault();
    window.addEventListener("dragstart", noDnd, { once: true });
    window.addEventListener("dragend", up, { once: true });
    window.addEventListener("mouseup", up, { once: true });
    window.addEventListener("blur", up);
    window.getSelection()?.removeAllRanges();
    document.body.classList.add("dragging-drawing");
  }
  const onUp = (e: React.PointerEvent) => {
    if (drag.current) { drag.current = null; return; }
    if (tool !== "cursor") createUp(e);
  };

  const creating = tool !== "cursor";
  function snap(p: number) { const t = p < 20 ? 1e-5 : p < 500 ? 1e-3 : 1e-2; return Math.round(p / t) * t; }
  const prec = (p: number) => p.toFixed(p < 20 ? 5 : p < 500 ? 3 : 2);

  /** Long/short position: green target zone, red stop zone, R:R and what happened next on the chart. */
  /** Long/short position like TradingView: whole edges are grab targets, labels only when hovered or selected. */
  const positionBox = (d: Drawing & { type: "position" }, sel: boolean) => {
    const x1 = timeToX(d.entry.time), x2 = timeToX(d.end), ye = priceToY(d.entry.price), ys = priceToY(d.sl), yt = priceToY(d.tp);
    const w = Math.max(6, x2 - x1);
    const long = d.side === "long";
    const risk = Math.abs(d.entry.price - d.sl), reward = Math.abs(d.tp - d.entry.price);
    const rr = risk > 0 ? reward / risk : 0;
    let outcome: "tp" | "sl" | null = null, hitX = x2;
    for (const c of candles) {
      if (c.time <= d.entry.time || c.time > d.end) continue;
      const hs = long ? c.low <= d.sl : c.high >= d.sl, ht = long ? c.high >= d.tp : c.low <= d.tp;
      if (hs || ht) { outcome = hs ? "sl" : "tp"; hitX = timeToX(c.time); break; }
    }
    const show = sel || hoverId === d.id;
    const body = (e: React.PointerEvent) => startBody(e, d);
    const pct = (p: number) => `${(((p - d.entry.price) / d.entry.price) * 100).toFixed(2)}%`;
    const tag = (cx: number, cy: number, text: string, fill: string) => {
      const tw = text.length * 6.4 + 14;
      return <g transform={`translate(${cx},${cy})`} style={{ cursor: "move" }} onPointerDown={body}>
        <rect x={-tw / 2} y={-10} width={tw} height={20} rx={4} fill={fill} />
        <text x={0} y={4} textAnchor="middle" className="pos-label">{text}</text>
      </g>;
    };
    const cx = x1 + w / 2;
    const outTxt = outcome === "tp" ? `  ·  hit +${rr.toFixed(2)}R` : outcome === "sl" ? "  ·  stopped −1R" : "";
    const edge = (y: number, end: "sl" | "tp" | "entry", cursor: string) =>
      <rect x={x1 - 8} y={y - 6} width={w + 16} height={12} fill="transparent" style={{ cursor, pointerEvents: "all" }}
        onPointerDown={(e) => { onSelect(d.id); startHandle(e, d, end); }} />;
    return (
      <g className="draw-obj" onPointerEnter={() => setHoverId(d.id)} onPointerLeave={() => setHoverId((h) => (h === d.id ? null : h))}>
        <rect x={x1} y={Math.min(ye, yt)} width={w} height={Math.abs(yt - ye)} fill="rgba(38,166,154,.20)" onPointerDown={body} className="hit-fill" />
        <rect x={x1} y={Math.min(ye, ys)} width={w} height={Math.abs(ys - ye)} fill="rgba(239,83,80,.20)" onPointerDown={body} className="hit-fill" />
        {outcome && <rect x={x1} y={Math.min(ye, outcome === "sl" ? ys : yt)} width={Math.max(0, hitX - x1)} height={Math.abs((outcome === "sl" ? ys : yt) - ye)}
          fill={outcome === "sl" ? "rgba(239,83,80,.22)" : "rgba(38,166,154,.22)"} pointerEvents="none" />}
        <line x1={x1} x2={x1 + w} y1={yt} y2={yt} stroke="#26a69a" strokeWidth={sel ? 1.5 : 1} pointerEvents="none" />
        <line x1={x1} x2={x1 + w} y1={ys} y2={ys} stroke="#ef5350" strokeWidth={sel ? 1.5 : 1} pointerEvents="none" />
        <line x1={x1} x2={x1 + w} y1={ye} y2={ye} stroke="#d1d4dc" strokeWidth={sel ? 1.5 : 1} pointerEvents="none" />
        {edge(yt, "tp", "ns-resize")}
        {edge(ys, "sl", "ns-resize")}
        {edge(ye, "entry", "ns-resize")}
        <rect x={x1 + w - 7} y={Math.min(yt, ys)} width={14} height={Math.abs(yt - ys)} fill="transparent" style={{ cursor: "ew-resize", pointerEvents: "all" }}
          onPointerDown={(e) => { onSelect(d.id); startHandle(e, d, "w"); }} />
        {show && <>
          {tag(cx, yt + (long ? -14 : 14), `Target ${prec(d.tp)}  (${pct(d.tp)})`, "#1f8c7f")}
          {tag(cx, ys + (long ? 14 : -14), `Stop ${prec(d.sl)}  (${pct(d.sl)})`, "#c64543")}
          {tag(cx, ye + (long ? 14 : -14), `${long ? "Long" : "Short"}  R:R ${rr.toFixed(2)}${outTxt}`, "#2a2f3a")}
        </>}
        {sel && <>
          <circle cx={x1} cy={yt} r={6} className="handle" onPointerDown={(e) => startHandle(e, d, "tp")} style={{ cursor: "ns-resize" }} />
          <circle cx={x1} cy={ys} r={6} className="handle" onPointerDown={(e) => startHandle(e, d, "sl")} style={{ cursor: "ns-resize" }} />
          <circle cx={x1} cy={ye} r={6} className="handle" onPointerDown={(e) => startHandle(e, d, "entry")} style={{ cursor: "ns-resize" }} />
          <circle cx={x1 + w} cy={ye} r={6} className="handle" onPointerDown={(e) => startHandle(e, d, "w")} style={{ cursor: "ew-resize" }} />
        </>}
      </g>
    );
  };

  return (
    <svg ref={svg} className={`draw-layer ${creating ? "creating" : ""}`} width={size.w} height={size.h}
      onPointerDown={creating ? createDown : undefined} onPointerMove={onMove} onPointerUp={onUp}>
      {creating && <rect width={size.w} height={size.h} fill="transparent" />}
      {tradeLines.map((t) => {
        const x1 = timeToX(t.from), x2 = Math.max(x1 + 4, timeToX(t.to));
        if (x2 < 0 || x1 > size.w) return null;
        const seg = (p: number, color: string, dash?: string) => { const y = priceToY(p); return <line x1={x1} x2={x2} y1={y} y2={y} stroke={color} strokeWidth={1.5} strokeDasharray={dash} />; };
        return <g key={`t${t.id}`} pointerEvents="none">
          {seg(t.entry, "#d1d4dc")}
          {seg(t.sl, "#ef5350", "5 3")}
          {t.tp !== null && seg(t.tp, "#26a69a", "5 3")}
        </g>;
      })}
      {drawings.map((d) => {
        const sel = d.id === selectedId;
        const dash = dashArray(d.style, d.width);
        if (d.type === "position") return <g key={d.id}>{positionBox(d, sel)}</g>;
        if (d.type === "hline") {
          const y = priceToY(d.price);
          return (
            <g key={d.id} className="draw-obj">
              <line x1={0} x2={size.w} y1={y} y2={y} stroke="transparent" strokeWidth={12} onPointerDown={(e) => startBody(e, d)} className="hit" />
              <line x1={0} x2={size.w} y1={y} y2={y} stroke={d.color} strokeWidth={d.width} strokeDasharray={dash} pointerEvents="none" />
              <g transform={`translate(${size.w - 2},${y})`} pointerEvents="none">
                <rect x={-62} y={-9} width={60} height={18} rx={3} fill={d.color} />
                <text x={-32} y={4} textAnchor="middle" className="draw-label">{prec(d.price)}</text>
              </g>
              {sel && <circle cx={size.w / 2} cy={y} r={6} className="handle" onPointerDown={(e) => startHandle(e, d, "a")} />}
            </g>
          );
        }
        const ax = timeToX(d.a.time), ay = priceToY(d.a.price), bx = timeToX(d.b.time), by = priceToY(d.b.price);
        return (
          <g key={d.id} className="draw-obj">
            <line x1={ax} y1={ay} x2={bx} y2={by} stroke="transparent" strokeWidth={12} onPointerDown={(e) => startBody(e, d)} className="hit" />
            <line x1={ax} y1={ay} x2={bx} y2={by} stroke={d.color} strokeWidth={d.width} strokeDasharray={dash} strokeLinecap="round" pointerEvents="none" />
            {sel && <>
              <circle cx={ax} cy={ay} r={6} className="handle" onPointerDown={(e) => startHandle(e, d, "a")} />
              <circle cx={bx} cy={by} r={6} className="handle" onPointerDown={(e) => startHandle(e, d, "b")} />
            </>}
          </g>
        );
      })}
      {orderLines.map((o) => {
        const y = priceToY(o.price);
        return (
          <g key={o.id}>
            {o.draggable && <line x1={0} x2={size.w} y1={y} y2={y} stroke="transparent" strokeWidth={12} className="hit order-hit"
              onPointerDown={(e) => { e.stopPropagation(); drag.current = { kind: "order", id: o.id }; beginDrag(); }} />}
            <line x1={0} x2={size.w} y1={y} y2={y} stroke={o.color} strokeWidth={1.5} strokeDasharray={o.id === "entry" ? undefined : "6 4"} pointerEvents="none" />
            <g transform={`translate(8,${y})`} pointerEvents="none">
              <rect x={0} y={-9} width={o.label.length * 6.2 + 12} height={18} rx={3} fill={o.color} />
              <text x={6} y={4} className="draw-label">{o.label}</text>
            </g>
          </g>
        );
      })}
      {tool === "replay" && hover && (() => {
        const x = timeToX(hover.time);
        return <g pointerEvents="none"><rect x={x} y={0} width={Math.max(0, size.w - x)} height={size.h} fill="rgba(41,98,255,.12)" />
          <line x1={x} x2={x} y1={0} y2={size.h} stroke="#2962ff" strokeWidth={2} /></g>;
      })()}
      {pending && (
        <g pointerEvents="none">
          <circle cx={timeToX(pending.time)} cy={priceToY(pending.price)} r={5} className="handle" />
          {hover && <line x1={timeToX(pending.time)} y1={priceToY(pending.price)} x2={timeToX(hover.time)} y2={priceToY(hover.price)} stroke={DRAW_COLOR} strokeWidth={2} strokeDasharray="6 4" />}
        </g>
      )}
    </svg>
  );
}
