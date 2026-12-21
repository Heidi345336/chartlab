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
}

export interface OrderLine { id: string; price: number; color: string; label: string; draggable: boolean }

type Drag =
  | { kind: "body"; id: string; startX: number; startY: number; orig: Drawing }
  | { kind: "handle"; id: string; end: "a" | "b" | "sl" | "tp" | "w" | "new"; orig: Drawing; sx?: number; sy?: number }
  | { kind: "order"; id: string };

/**
 * SVG layer over the price pane. Lines are objects: click to select (handles appear), drag the line or a handle
 * to move it, Delete to remove. Times map to bar positions, so a line stays put when you zoom or scroll.
 */
export function DrawingLayer({ chart, series, candles, barSeconds, tool, drawings, selectedId, onSelect, onCreate, onChange, orderLines = [], onOrderLine, onReplayPick }: Props) {
  const [, setFrame] = useState(0);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [pending, setPending] = useState<Point | null>(null);
  const [hover, setHover] = useState<Point | null>(null);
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
      const entry = pointAt(x, y);
      let idx = candles.findIndex((c) => c.time >= entry.time); if (idx < 0) idx = candles.length - 1;
      const from = Math.max(0, idx - 14); let sum = 0;
      for (let i = from; i <= idx; i++) sum += candles[i]!.high - candles[i]!.low;
      const risk = (sum / (idx - from + 1)) * 1.5 || entry.price * 0.002;
      const sg = tool === "long" ? 1 : -1;
      const pos: Drawing = { id: newId(), color: DRAW_COLOR, width: 2, style: "solid", type: "position", side: tool, entry, sl: entry.price - sg * risk, tp: entry.price + sg * risk * 2, end: entry.time + 30 * barSeconds };
      onCreate(pos);
      downAt.current = null;
      drag.current = { kind: "handle", id: pos.id, end: "new", orig: pos, sx: x, sy: y };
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
    e.stopPropagation();
    onSelect(dr.id);
    const { x, y } = local(e);
    drag.current = { kind: "body", id: dr.id, startX: x, startY: y, orig: dr };
    svg.current?.setPointerCapture(e.pointerId);
  };
  const startHandle = (e: React.PointerEvent, dr: Drawing, end: "a" | "b" | "sl" | "tp" | "w") => {
    e.stopPropagation();
    drag.current = { kind: "handle", id: dr.id, end, orig: dr };
    svg.current?.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const { x, y } = local(e);
    if ((tool === "trend" && pending) || tool === "replay") setHover(pointAt(x, y));
    const g = drag.current;
    if (!g) return;
    if (g.kind === "order") { onOrderLine?.(g.id, yToPrice(y)); return; }
    const o = g.orig;
    if (g.kind === "handle" && o.type === "position") {
      const p = yToPrice(y);
      if (g.end === "sl") onChange({ ...o, sl: p });
      else if (g.end === "tp") onChange({ ...o, tp: p });
      else if (g.end === "w") { const t = xToTime(x); if (t > o.entry.time) onChange({ ...o, end: t }); }
      else if (g.end === "new") {
        if (Math.hypot(x - (g.sx ?? x), y - (g.sy ?? y)) < 6) return;
        const sg = o.side === "long" ? 1 : -1;
        const risk = Math.max(Math.abs(o.entry.price - yToPrice(y)), 1e-9);
        const t = xToTime(x);
        onChange({ ...o, sl: o.entry.price - sg * risk, tp: o.entry.price + sg * risk * 2, end: t > o.entry.time + 2 * barSeconds ? t : o.entry.time + 30 * barSeconds });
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
        onChange({ ...o, entry: { time: t, price: o.entry.price + dp }, sl: o.sl + dp, tp: o.tp + dp, end: o.end + (t - o.entry.time) });
      }
      else {
        const mv = (p: Point): Point => ({ time: xToTime(timeToX(p.time) + dx), price: yToPrice(priceToY(p.price) + dy) });
        onChange({ ...o, a: mv(o.a), b: mv(o.b) });
      }
    }
  };
  const onUp = (e: React.PointerEvent) => {
    if (drag.current) { drag.current = null; return; }
    if (tool !== "cursor") createUp(e);
  };

  const creating = tool !== "cursor";
  const prec = (p: number) => p.toFixed(p < 20 ? 5 : p < 500 ? 3 : 2);

  /** Long/short position: green target zone, red stop zone, R:R and what happened next on the chart. */
  const positionBox = (d: Drawing & { type: "position" }, sel: boolean) => {
    const x1 = timeToX(d.entry.time), x2 = timeToX(d.end), ye = priceToY(d.entry.price), ys = priceToY(d.sl), yt = priceToY(d.tp);
    const risk = Math.abs(d.entry.price - d.sl), reward = Math.abs(d.tp - d.entry.price);
    const rr = risk > 0 ? reward / risk : 0;
    // Outcome: first bar after entry (up to the right edge) that touches the stop or the target. Stop wins a tie.
    let outcome: string | null = null, endX = x2;
    const long = d.side === "long";
    for (const c of candles) {
      if (c.time <= d.entry.time || c.time > d.end) continue;
      const hitSl = long ? c.low <= d.sl : c.high >= d.sl, hitTp = long ? c.high >= d.tp : c.low <= d.tp;
      if (hitSl || hitTp) { outcome = hitSl ? "Stopped out  -1R" : `Target hit  +${rr.toFixed(2)}R`; endX = timeToX(c.time); break; }
    }
    const w = Math.max(4, x2 - x1);
    const body = (e: React.PointerEvent) => startBody(e, d);
    const pct = (p: number) => `${(((p - d.entry.price) / d.entry.price) * 100).toFixed(2)}%`;
    const lbl = (x: number, y: number, text: string, fill: string) => (
      <g transform={`translate(${x},${y})`} pointerEvents="none">
        <rect x={-text.length * 3.1 - 6} y={-9} width={text.length * 6.2 + 12} height={18} rx={3} fill={fill} />
        <text x={0} y={4} textAnchor="middle" className="draw-label pos-label">{text}</text>
      </g>
    );
    return (
      <g className="draw-obj">
        <rect x={x1} y={Math.min(ye, yt)} width={w} height={Math.abs(yt - ye)} fill="rgba(38,166,154,.22)" stroke={sel ? "#26a69a" : "none"} onPointerDown={body} className="hit-fill" />
        <rect x={x1} y={Math.min(ye, ys)} width={w} height={Math.abs(ys - ye)} fill="rgba(239,83,80,.22)" stroke={sel ? "#ef5350" : "none"} onPointerDown={body} className="hit-fill" />
        {outcome && <rect x={x1} y={Math.min(ye, outcome.startsWith("Stopped") ? ys : yt)} width={Math.max(0, endX - x1)} height={Math.abs((outcome.startsWith("Stopped") ? ys : yt) - ye)}
          fill={outcome.startsWith("Stopped") ? "rgba(239,83,80,.25)" : "rgba(38,166,154,.25)"} pointerEvents="none" />}
        <line x1={x1} x2={x1 + w} y1={ye} y2={ye} stroke="#b0b6c3" strokeWidth={1.5} pointerEvents="none" />
        <>
          {lbl(x1 + w / 2, yt + (long ? -12 : 12), `Target ${prec(d.tp)} (${pct(d.tp)})`, "#26a69a")}
          {lbl(x1 + w / 2, ys + (long ? 12 : -12), `Stop ${prec(d.sl)} (${pct(d.sl)})`, "#ef5350")}
          {lbl(x1 + w / 2, ye, `${long ? "Long" : "Short"}  R:R ${rr.toFixed(2)}${outcome ? `  ·  ${outcome}` : ""}`, "#2a2f3a")}
        </>
        {sel && <>
          <rect x={x1 - 5} y={yt - 5} width={10} height={10} className="handle" onPointerDown={(e) => startHandle(e, d, "tp")} style={{ cursor: "ns-resize" }} />
          <rect x={x1 - 5} y={ys - 5} width={10} height={10} className="handle" onPointerDown={(e) => startHandle(e, d, "sl")} style={{ cursor: "ns-resize" }} />
          <circle cx={x1} cy={ye} r={6} className="handle" onPointerDown={body} />
          <rect x={x1 + w - 5} y={ye - 5} width={10} height={10} className="handle" onPointerDown={(e) => startHandle(e, d, "w")} style={{ cursor: "ew-resize" }} />
        </>}
      </g>
    );
  };

  return (
    <svg ref={svg} className={`draw-layer ${creating ? "creating" : ""}`} width={size.w} height={size.h}
      onPointerDown={creating ? createDown : undefined} onPointerMove={onMove} onPointerUp={onUp}>
      {creating && <rect width={size.w} height={size.h} fill="transparent" />}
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
              onPointerDown={(e) => { e.stopPropagation(); drag.current = { kind: "order", id: o.id }; svg.current?.setPointerCapture(e.pointerId); }} />}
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
