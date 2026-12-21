import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, createChart, createSeriesMarkers, CrosshairMode, LineSeries, LineStyle,
  type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type UTCTimestamp,
} from "lightweight-charts";
import type { Candle, IndicatorResult, IndicatorSpec, NewsEvent, Trade } from "@chartlab/contract";
import type { Tool } from "./ToolRail.js";

export type Drawing =
  | { type: "hline"; price: number; color: string }
  | { type: "trend"; a: { time: number; price: number }; b: { time: number; price: number }; color: string };

interface Props {
  candles: Candle[];
  indicators: IndicatorResult[];
  specs: IndicatorSpec[];
  trades: Trade[];
  selectedTrade: Trade | null;
  /** Called when the user scrolls near the left edge. */
  onNeedOlder: () => void;
  /** When this changes, the chart scrolls to show this time. */
  focus: { time: number; seq: number } | null;
  tool: Tool;
  drawings: Drawing[];
  onAddDrawing: (d: Drawing) => void;
  news: NewsEvent[];
}

const ts = (t: number) => t as UTCTimestamp;

export function Chart({ candles, indicators, specs, trades, selectedTrade, onNeedOlder, focus, tool, drawings, onAddDrawing, news }: Props) {
  const newsLayer = useRef<HTMLDivElement>(null);
  const newsRef = useRef<{ news: NewsEvent[]; candles: Candle[] }>({ news, candles });
  newsRef.current = { news, candles };
  const drawNewsRef = useRef<() => void>(() => {});
  const [trendStarted, setTrendStarted] = useState(false);
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const addRef = useRef(onAddDrawing);
  addRef.current = onAddDrawing;
  const pendingTrend = useRef<{ time: number; price: number } | null>(null);
  const drawLines = useRef<IPriceLine[]>([]);
  const drawSeries = useRef<ISeriesApi<"Line">[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const lineRefs = useRef<ISeriesApi<"Line">[]>([]);
  const priceLines = useRef<IPriceLine[]>([]);
  const olderRef = useRef(onNeedOlder);
  olderRef.current = onNeedOlder;
  const firstTime = useRef<number | null>(null);
  const lastTime = useRef<number | null>(null);

  // Create the chart once.
  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, {
      autoSize: true,
      // Logo hidden; the TradingView credit their licence asks for is a text link in the toolbar instead.
      layout: { attributionLogo: false, background: { type: ColorType.Solid, color: "#0f1115" }, textColor: "#c9ccd3", panes: { separatorColor: "#2a2e39" } },
      grid: { vertLines: { color: "#1c1f26" }, horzLines: { color: "#1c1f26" } },
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: "#2a2e39" },
      rightPriceScale: { borderColor: "#2a2e39" },
      // Drag the chart any direction; drag the price or time scale to stretch it; double-click a scale to reset it.
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true } },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#26a69a", downColor: "#ef5350", borderVisible: false, wickUpColor: "#26a69a", wickDownColor: "#ef5350",
    });
    chartRef.current = chart;
    candleRef.current = series;
    markersRef.current = createSeriesMarkers(series, []);
    const el = box.current;

    // Mouse handling on the chart itself:
    // - dragging up or down switches off price auto-fit, so the chart moves freely in every direction;
    // - a click (press and release without moving) with a drawing tool places a point.
    //   Read straight from the mouse so quick clicks are never lost.
    let down: { x: number; y: number; range: { from: number; to: number } | null } | null = null;
    let vertical = false;
    const onDown = (e: MouseEvent) => {
      const r = chart.priceScale("right").getVisibleRange();
      down = { x: e.clientX, y: e.clientY, range: r ? { from: r.from, to: r.to } : null };
      vertical = false;
    };
    const onMove = (e: MouseEvent) => {
      if (!down || !down.range || (e.buttons & 1) === 0) return;
      const dy = e.clientY - down.y;
      if (!vertical && Math.abs(dy) < 4) return;
      const rect = el.getBoundingClientRect();
      if (down.x - rect.left > chart.paneSize(0).width) return; // dragging the price scale itself: library stretches it
      if (!vertical) { chart.priceScale("right").applyOptions({ autoScale: false }); vertical = true; }
      const perPx = (down.range.to - down.range.from) / chart.paneSize(0).height;
      chart.priceScale("right").setVisibleRange({ from: down.range.from + dy * perPx, to: down.range.to + dy * perPx });
    };
    const onUp = (e: MouseEvent) => {
      const d = down;
      down = null;
      const t = toolRef.current;
      if (!d || t === "cursor" || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (x > chart.paneSize(0).width || y > chart.paneSize(0).height) return; // on a scale, not the price pane
      const price = series.coordinateToPrice(y);
      if (price === null) return;
      if (t === "hline") { addRef.current({ type: "hline", price, color: "#e6eef6" }); return; }
      const time = chart.timeScale().coordinateToTime(x);
      if (time === null) return;
      const pt = { time: time as number, price };
      if (!pendingTrend.current) { pendingTrend.current = pt; setTrendStarted(true); return; }
      const a = pendingTrend.current;
      pendingTrend.current = null;
      setTrendStarted(false);
      if (a.time !== pt.time) addRef.current({ type: "trend", a, b: pt, color: "#e6eef6" });
    };
    el.addEventListener("mousedown", onDown);
    el.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { if (r && r.from < 30) olderRef.current(); drawNewsRef.current(); });
    chart.timeScale().subscribeSizeChange(() => drawNewsRef.current());

    // News: a triangle per bar along the bottom of the price pane, with the release time (UTC) inside.
    const pad = (n: number) => String(n).padStart(2, "0");
    const hhmm = (t: number) => { const d = new Date(t * 1000); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
    drawNewsRef.current = () => {
      const layer = newsLayer.current;
      if (!layer) return;
      const { news: ev, candles: cs } = newsRef.current;
      layer.replaceChildren();
      if (!ev.length || !cs.length) return;
      const ts2 = chart.timeScale();
      const range = ts2.getVisibleLogicalRange();
      if (!range) return;
      const width = chart.paneSize(0).width;
      layer.style.width = `${width}px`;
      layer.style.top = `${chart.paneSize(0).height - 30}px`;
      // Group events by the bar they fall in.
      const groups = new Map<number, NewsEvent[]>();
      let bi = 0;
      for (const e of ev) {
        while (bi + 1 < cs.length && cs[bi + 1]!.time <= e.time) bi++;
        if (cs[bi]!.time > e.time) continue;
        if (bi < range.from - 1 || bi > range.to + 1) continue;
        const g = groups.get(bi);
        if (g) g.push(e); else groups.set(bi, [e]);
      }
      const barPx = width / Math.max(1, range.to - range.from);
      let lastX = -Infinity;
      for (const [i, g] of groups) {
        const x = ts2.logicalToCoordinate(i as never);
        if (x === null || x < 0 || x > width) continue;
        if (x - lastX < 30 && barPx < 30) continue; // too crowded at this zoom: skip overlapping triangles
        lastX = x;
        const el2 = document.createElement("div");
        // Colour = highest impact on this bar: red high, yellow medium, green low.
        const rank = (i: string) => (/high/i.test(i) ? 3 : /med/i.test(i) ? 2 : 1);
        const top = Math.max(...g.map((e) => rank(e.impact)));
        el2.className = `news-tri ${top === 3 ? "high" : top === 2 ? "medium" : "low"}`;
        el2.style.left = `${x}px`;
        el2.innerHTML = `<span>${hhmm(g[0]!.time)}</span>${g.length > 1 ? `<b>${g.length}</b>` : ""}`;
        el2.title = g.map((e) => `${hhmm(e.time)} UTC  ${e.currency}  [${e.impact}]  ${e.title}`).join("\n");
        layer.appendChild(el2);
      }
    };
    return () => { el.removeEventListener("mousedown", onDown); el.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); chart.remove(); chartRef.current = null; candleRef.current = null; lineRefs.current = []; drawSeries.current = []; drawLines.current = []; priceLines.current = []; markersRef.current = null; };
  }, []);

  // Candles. Keeps the view steady when older bars are added on the left.
  useEffect(() => {
    const chart = chartRef.current, series = candleRef.current;
    if (!chart || !series) return;
    const prevFirst = firstTime.current;
    const range = chart.timeScale().getVisibleRange();
    const ref = candles[candles.length - 1]?.close ?? 0;
    const precision = ref < 20 ? 5 : ref < 500 ? 3 : 2;
    series.applyOptions({ priceFormat: { type: "price", precision, minMove: 1 / 10 ** precision } });
    series.setData(candles.map((c) => ({ time: ts(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));
    const newFirst = candles[0]?.time ?? null;
    const prepended = prevFirst !== null && newFirst !== null && newFirst < prevFirst && candles[candles.length - 1]?.time === lastTime.current;
    if (prepended && range) chart.timeScale().setVisibleRange(range);
    else if (candles.length) {
      // New symbol, timeframe or jump: show the latest bars and fit prices again.
      chart.priceScale("right").applyOptions({ autoScale: true });
      chart.timeScale().setVisibleLogicalRange({ from: candles.length - 150, to: candles.length + 5 });
    }
    lastTime.current = candles[candles.length - 1]?.time ?? null;
    firstTime.current = newFirst;
  }, [candles]);

  // Indicator lines. Overlays share the price pane; others get their own pane each.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    for (const s of lineRefs.current) chart.removeSeries(s);
    lineRefs.current = [];
    let pane = 0;
    for (const ind of indicators) {
      const spec = specs.find((s) => s.id === ind.id);
      const color = spec?.color ?? "#f0b90b";
      const paneIndex = ind.pane === "overlay" ? 0 : ++pane;
      ind.lines.forEach((line, li) => {
        const s = chart.addSeries(LineSeries, {
          color, lineWidth: li === 1 && ind.kind === "BB" ? 1 : 2, lineStyle: li === 1 && ind.kind === "BB" ? LineStyle.Dashed : LineStyle.Solid,
          priceLineVisible: false, lastValueVisible: true, title: line.name, crosshairMarkerVisible: false,
        }, paneIndex);
        s.setData(line.values.map((v, i) => {
          const time = ts(candles[i]?.time ?? 0);
          return v === null ? { time } : { time, value: v };
        }).filter((p) => p.time !== 0));
        lineRefs.current.push(s);
      });
    }
    // Drop panes left over from removed indicators.
    const panes = chart.panes();
    for (let i = panes.length - 1; i > pane; i--) chart.removePane(i);
  }, [indicators, specs, candles]);

  // Trade markers for bars currently loaded.
  useEffect(() => {
    const m = markersRef.current;
    if (!m) return;
    const first = candles[0]?.time ?? Infinity, last = candles[candles.length - 1]?.time ?? -Infinity;
    const marks: SeriesMarker<Time>[] = [];
    for (const t of trades) {
      if (t.entryTime >= first && t.entryTime <= last) {
        marks.push({ time: ts(t.entryTime), position: t.side === "long" ? "belowBar" : "aboveBar", shape: t.side === "long" ? "arrowUp" : "arrowDown", color: t.side === "long" ? "#4caf50" : "#ff5252", text: `#${t.id}` });
      }
      if (t.exitTime >= first && t.exitTime <= last) {
        marks.push({ time: ts(t.exitTime), position: t.side === "long" ? "aboveBar" : "belowBar", shape: "circle", color: t.r > 0 ? "#4caf50" : "#ff5252", text: `${t.r >= 0 ? "+" : ""}${t.r.toFixed(2)}R` });
      }
    }
    marks.sort((a, b) => (a.time as number) - (b.time as number));
    m.setMarkers(marks);
  }, [trades, candles]);

  // Entry / SL / TP lines for the selected trade.
  useEffect(() => {
    const s = candleRef.current;
    if (!s) return;
    for (const l of priceLines.current) s.removePriceLine(l);
    priceLines.current = [];
    if (!selectedTrade) return;
    const add = (price: number, color: string, title: string) =>
      priceLines.current.push(s.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true }));
    add(selectedTrade.entryPrice, "#9aa0ac", `Entry #${selectedTrade.id}`);
    add(selectedTrade.sl, "#ff5252", "SL");
    if (selectedTrade.tp !== null) add(selectedTrade.tp, "#4caf50", "TP");
  }, [selectedTrade]);

  useEffect(() => { drawNewsRef.current(); }, [news, candles]);

  // Drawings.
  useEffect(() => { pendingTrend.current = null; setTrendStarted(false); }, [tool]);
  useEffect(() => {
    const chart = chartRef.current, s = candleRef.current;
    if (!chart || !s) return;
    for (const l of drawLines.current) s.removePriceLine(l);
    for (const x of drawSeries.current) chart.removeSeries(x);
    drawLines.current = []; drawSeries.current = [];
    for (const d of drawings) {
      if (d.type === "hline") {
        drawLines.current.push(s.createPriceLine({ price: d.price, color: d.color, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true }));
      } else {
        const [p, q] = d.a.time < d.b.time ? [d.a, d.b] : [d.b, d.a];
        const ls = chart.addSeries(LineSeries, { color: d.color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null }, 0);
        ls.setData([{ time: ts(p.time), value: p.price }, { time: ts(q.time), value: q.price }]);
        drawSeries.current.push(ls);
      }
    }
  }, [drawings, candles]);

  // Scroll to a time on request.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !focus || candles.length === 0) return;
    let idx = candles.findIndex((c) => c.time >= focus.time);
    if (idx < 0) idx = candles.length - 1;
    chart.timeScale().setVisibleLogicalRange({ from: idx - 80, to: idx + 40 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  return (
    <>
      <div ref={box} className={`chart ${tool !== "cursor" ? "drawing" : ""}`} />
      <div ref={newsLayer} className="news-layer" />
      {tool !== "cursor" && (
        <div className="draw-hint">
          {tool === "hline" ? "Click a price to place a horizontal line" : trendStarted ? "Now click the end point" : "Click the start point of the trend line"}
          <span>Esc to cancel</span>
        </div>
      )}
      <a className="brand-logo" href="https://www.pueanalytics.com" target="_blank" rel="noreferrer" title="PUE Analytics">
        <img src="/brand/pue-analytics.svg" alt="PUE Analytics" />
      </a>
      <button className="autofit" title="Fit prices to the screen again (or double-click the price scale)"
        onClick={() => chartRef.current?.priceScale("right").applyOptions({ autoScale: true })}>Auto</button>
    </>
  );
}
