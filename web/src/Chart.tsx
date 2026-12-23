import { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries, ColorType, createChart, createSeriesMarkers, CrosshairMode, LineSeries, LineStyle, LineType,
  type IChartApi, type IPriceLine, type MouseEventParams, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type UTCTimestamp,
} from "lightweight-charts";
import type { Candle, IndicatorResult, IndicatorSpec, NewsEvent, Trade, SetupNote } from "@chartlab/contract";
import type { Tool } from "./ToolRail.js";
import type { Drawing } from "./drawings.js";
import { DrawingLayer, type OrderLine, type TradeLine } from "./DrawingLayer.js";

export type { Drawing } from "./drawings.js";

interface Props {
  candles: Candle[];
  indicators: IndicatorResult[];
  specs: IndicatorSpec[];
  trades: Trade[];
  /** Setup steps a bot logged; drawn as small markers. */
  setups?: SetupNote[];
  selectedTrade: Trade | null;
  /** Bot trades drawn as entry / stop / target lines (read-only). */
  positions?: Trade[];
  /** Called when the user scrolls near the left edge. */
  onNeedOlder: () => void;
  /** When this changes, the chart scrolls to show this time. */
  focus: { time: number; seq: number } | null;
  tool: Tool;
  drawings: Drawing[];
  onCreateDrawing: (d: Drawing) => void;
  onChangeDrawing: (d: Drawing) => void;
  selectedDrawing: string | null;
  onSelectDrawing: (id: string | null) => void;
  barSeconds: number;
  orderLines?: OrderLine[];
  onOrderLine?: (id: string, price: number) => void;
  /** Replay: keep the view still while bars are added on the right. */
  replaying?: boolean;
  /** When this changes (and is not 0), show every bar. */
  fitSeq?: number;
  /** Changes only when the app loads a fresh set of bars (symbol, timeframe, Latest, Go to): the one time the view resets. */
  resetKey?: number;
  onReplayPick?: (time: number) => void;
  news: NewsEvent[];
}

const ts = (t: number) => t as UTCTimestamp;

export function Chart({ candles, indicators, specs, trades, setups, selectedTrade, positions = [], onNeedOlder, focus, tool, drawings, onCreateDrawing, onChangeDrawing, selectedDrawing, onSelectDrawing, barSeconds, news, orderLines, onOrderLine, replaying, fitSeq = 0, resetKey = 0, onReplayPick }: Props) {
  const newsLayer = useRef<HTMLDivElement>(null);
  const newsRef = useRef<{ news: NewsEvent[]; candles: Candle[]; ahead: number; barSeconds: number }>({ news, candles, ahead: 0, barSeconds });
  // In replay the calendar is known in advance: show the next 24 hours of releases to the right of the last bar.
  newsRef.current = { news, candles, ahead: replaying ? 86400 : 0, barSeconds };
  const drawNewsRef = useRef<() => void>(() => {});
  const [ready, setReady] = useState<{ chart: IChartApi; series: ISeriesApi<"Candlestick"> } | null>(null);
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
      // Crosshair time label: short weekday first, e.g. "Fri 13 Mar '26 01:00" (UTC).
      localization: {
        timeFormatter: (t: Time) => {
          const d = new Date((t as number) * 1000);
          const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
          const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
          const hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
          return `${day} ${d.getUTCDate()} ${mon} '${String(d.getUTCFullYear()).slice(2)}  ${hh}:${mm}`;
        },
      },
      layout: { attributionLogo: false, background: { type: ColorType.Solid, color: "#0f1115" }, textColor: "#c9ccd3", panes: { separatorColor: "#2a2e39" } },
      grid: { vertLines: { color: "#1c1f26" }, horzLines: { color: "#1c1f26" } },
      crosshair: { mode: CrosshairMode.Normal },
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: "#2a2e39", minBarSpacing: 0.05 },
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
    // drawings are handled by DrawingLayer on top.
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
    const onUp = () => { down = null; };
    el.addEventListener("mousedown", onDown);
    el.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { if (r && r.from < 30) olderRef.current(); drawNewsRef.current(); });
    chart.timeScale().subscribeSizeChange(() => drawNewsRef.current());

    // News: a triangle per bar along the bottom of the price pane, with the release time (UTC) inside.
    const pad = (n: number) => String(n).padStart(2, "0");
    const hhmm = (t: number) => { const d = new Date(t * 1000); return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
    setReady({ chart, series });
    drawNewsRef.current = () => {
      const layer = newsLayer.current;
      if (!layer) return;
      const { news: ev, candles: cs, ahead, barSeconds: bs } = newsRef.current;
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
      const lastT = cs[cs.length - 1]!.time;
      for (const e of ev) {
        while (bi + 1 < cs.length && cs[bi + 1]!.time <= e.time) bi++;
        if (cs[bi]!.time > e.time) continue;
        let at = bi;
        if (bi === cs.length - 1 && e.time >= lastT + bs) { // after the last bar
          if (e.time > lastT + ahead) continue;
          at = bi + Math.floor((e.time - lastT) / bs);
        }
        if (at < range.from - 1 || at > range.to + 1) continue;
        const g = groups.get(at);
        if (g) g.push(e); else groups.set(at, [e]);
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
        el2.className = `news-tri ${top === 3 ? "high" : top === 2 ? "medium" : "low"}${i >= cs.length ? " upcoming" : ""}`;
        el2.style.left = `${x}px`;
        el2.innerHTML = `<span>${hhmm(g[0]!.time)}</span>${g.length > 1 ? `<b>${g.length}</b>` : ""}`;
        el2.title = (i >= cs.length ? "Coming up:\n" : "") + g.map((e) => `${hhmm(e.time)}  ${e.currency}  [${e.impact}]  ${e.title}`).join("\n");
        layer.appendChild(el2);
      }
    };
    return () => { el.removeEventListener("mousedown", onDown); el.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); chart.remove(); chartRef.current = null; candleRef.current = null; setReady(null); lineRefs.current = []; priceLines.current = []; markersRef.current = null; };
  }, []);

  const lastReset = useRef(-1);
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
    const appended = prevFirst !== null && newFirst === prevFirst && lastTime.current !== null && (candles[candles.length - 1]?.time ?? 0) > lastTime.current;
    const fresh = resetKey !== lastReset.current;
    lastReset.current = resetKey;
    if (!fresh && prevFirst !== null && range && candles.length) {
      // The old view can fall outside the new bars (e.g. a teach jump); the chart library throws then, so start fresh instead.
      if (prepended || !appended || !replaying) {
        try { chart.timeScale().setVisibleRange(range); }
        catch { chart.timeScale().setVisibleLogicalRange({ from: candles.length - 150, to: candles.length + 5 }); }
      }
    }
    else if (candles.length) {
      // New symbol, timeframe or jump: show the latest bars and fit prices again.
      chart.priceScale("right").applyOptions({ autoScale: true });
      chart.timeScale().setVisibleLogicalRange({ from: candles.length - 150, to: candles.length + 5 });
    }
    lastTime.current = candles[candles.length - 1]?.time ?? null;
    firstTime.current = newFirst;
  }, [candles, resetKey]);

  // Indicator lines. Overlays share the price pane; others get their own pane each.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    // Rebuilding the lines must never move the view the user scrolled to.
    const keep = chart.timeScale().getVisibleLogicalRange();
    for (const s of lineRefs.current) chart.removeSeries(s);
    lineRefs.current = [];
    let pane = 0;
    for (const ind of indicators) {
      const spec = specs.find((s) => s.id === ind.id);
      const color = spec?.color ?? "#f0b90b";
      const paneIndex = ind.pane === "overlay" ? 0 : ++pane;
      ind.lines.forEach((line, li) => {
        const s = chart.addSeries(LineSeries, {
          color: line.color ?? color, lineWidth: (li === 1 && ind.kind === "BB") || line.step ? 1 : 2,
          lineStyle: (li === 1 && ind.kind === "BB") || line.dashed ? LineStyle.Dashed : LineStyle.Solid, lineType: line.step ? LineType.WithSteps : LineType.Simple,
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
    if (keep) chart.timeScale().setVisibleLogicalRange(keep);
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
    for (const s of setups ?? []) {
      if (s.time < first || s.time > last) continue;
      const color = s.kind === "order" ? "#5b8cff" : s.kind === "skip" ? "#8a8f99" : "#f5c542";
      marks.push({ time: ts(s.time), position: "aboveBar", shape: "square", color, size: 0.6, text: s.text.length > 22 ? `${s.text.slice(0, 21)}…` : s.text });
    }
    marks.sort((a, b) => (a.time as number) - (b.time as number));
    m.setMarkers(marks);
  }, [trades, setups, candles]);

  // Hovering a bar with setup notes shows them in full (the markers only fit a short label).
  const [noteTip, setNoteTip] = useState<{ x: number; y: number; lines: string[] } | null>(null);
  const tipRef = useRef({ setups, barSeconds, last: 0 });
  tipRef.current = { setups, barSeconds, last: candles[candles.length - 1]?.time ?? 0 };
  useEffect(() => {
    const chart = ready?.chart;
    if (!chart) return;
    const onMove = (p: MouseEventParams<Time>) => {
      const { setups: notes, barSeconds: sec, last } = tipRef.current;
      const t = typeof p.time === "number" ? p.time : null;
      const here = t === null || !p.point || t > last ? [] : (notes ?? []).filter((s) => s.time >= t && s.time < t + sec);
      setNoteTip(here.length && p.point ? { x: p.point.x, y: p.point.y, lines: here.map((s) => s.text) } : null);
    };
    chart.subscribeCrosshairMove(onMove);
    return () => chart.unsubscribeCrosshairMove(onMove);
  }, [ready]);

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

  useEffect(() => { drawNewsRef.current(); }, [news, candles, replaying]);

  // Page mode: fit the whole page on screen.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !fitSeq || !candles.length) return;
    chart.priceScale("right").applyOptions({ autoScale: true });
    chart.timeScale().setVisibleLogicalRange({ from: -2, to: candles.length + 2 });
  }, [fitSeq]); // eslint-disable-line react-hooks/exhaustive-deps
  // Page mode: when the chart changes size (layout switch, panel toggle, full screen), fit the page again.
  const fitLen = useRef(0);
  fitLen.current = fitSeq ? candles.length : 0;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let last = el.clientWidth;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (w === last) return;
      last = w;
      const n = fitLen.current, chart = chartRef.current;
      if (n && chart) requestAnimationFrame(() => chart.timeScale().setVisibleLogicalRange({ from: -2, to: n + 2 }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Scroll to a time on request.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !focus || candles.length === 0) return;
    let idx = candles.findIndex((c) => c.time >= focus.time);
    if (idx < 0) idx = candles.length - 1;
    chart.timeScale().setVisibleLogicalRange({ from: idx - 80, to: idx + 40 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  // Bot trades as lines (entry, stop, target). During a replay only trades that have started are shown, and the lines
  // stop at the current bar so the outcome is not given away.
  const tradeLines = useMemo<TradeLine[]>(() => {
    const first = candles[0]?.time, last = candles[candles.length - 1]?.time;
    if (first === undefined || last === undefined) return [];
    return positions.filter((t) => t.entryTime <= last && t.exitTime >= first)
      .map((t) => ({ id: t.id, from: t.entryTime, to: Math.min(t.exitTime, last), entry: t.entryPrice, sl: t.sl, tp: t.tp }));
  }, [positions, candles]);
  
  return (
    <>
      <div ref={box} className={`chart ${tool !== "cursor" ? "drawing" : ""}`} onPointerDown={() => { if (selectedDrawing) onSelectDrawing(null); }} />
      <div ref={newsLayer} className="news-layer" />
      {noteTip && <div className="note-tip" style={{ left: noteTip.x + 14, top: Math.max(4, noteTip.y - 10) }}>{noteTip.lines.map((l, i) => <div key={i}>{l}</div>)}</div>}
      <DrawingLayer chart={ready?.chart ?? null} series={ready?.series ?? null} candles={candles} barSeconds={barSeconds} tool={tool}
        drawings={drawings} tradeLines={tradeLines} selectedId={selectedDrawing} onSelect={onSelectDrawing} onCreate={onCreateDrawing} onChange={onChangeDrawing} orderLines={orderLines} onOrderLine={onOrderLine} {...(onReplayPick ? { onReplayPick } : {})} />
      {tool !== "cursor" && (
        <div className="draw-hint">{tool === "replay" ? "Click a bar to start the replay from there" : tool === "long" || tool === "short" ? `Click the entry price for a ${tool} position` : tool === "hline" ? "Click a price to place a horizontal line" : "Click (or drag) from the start point to the end point"}<span>Esc to cancel</span></div>
      )}
      <a className="brand-logo" href="https://www.pueanalytics.com" target="_blank" rel="noreferrer" title="PUE Analytics">
        <img src="/brand/pue-analytics.svg" alt="PUE Analytics" />
      </a>
      <button className="autofit" title="Fit prices to the screen again (or double-click the price scale)"
        onClick={() => chartRef.current?.priceScale("right").applyOptions({ autoScale: true })}>Auto</button>
    </>
  );
}
