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
  | { kind: "handle"; id: string; end: "a" | "b"; orig: Drawing }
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
  const startHandle = (e: React.PointerEvent, dr: Drawing, end: "a" | "b") => {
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
    if (g.kind === "handle" && o.type === "trend") onChange({ ...o, [g.end]: pointAt(x, y) });
    else if (g.kind === "handle" && o.type === "hline") onChange({ ...o, price: yToPrice(y) });
    else if (g.kind === "body") {
      const dx = x - g.startX, dy = y - g.startY;
      if (o.type === "hline") onChange({ ...o, price: yToPrice(priceToY(o.price) + dy) });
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

  return (
    <svg ref={svg} className={`draw-layer ${creating ? "creating" : ""}`} width={size.w} height={size.h}
      onPointerDown={creating ? createDown : undefined} onPointerMove={onMove} onPointerUp={onUp}>
      {creating && <rect width={size.w} height={size.h} fill="transparent" />}
      {drawings.map((d) => {
        const sel = d.id === selectedId;
        const dash = dashArray(d.style, d.width);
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
