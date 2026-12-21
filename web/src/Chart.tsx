import { useEffect, useRef } from "react";
import {
  CandlestickSeries, ColorType, createChart, createSeriesMarkers, CrosshairMode, LineSeries, LineStyle,
  type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type UTCTimestamp,
} from "lightweight-charts";
import type { Candle, IndicatorResult, IndicatorSpec, Trade } from "@chartlab/contract";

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
}

const ts = (t: number) => t as UTCTimestamp;

export function Chart({ candles, indicators, specs, trades, selectedTrade, onNeedOlder, focus }: Props) {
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
    // Free vertical movement: the price scale stops auto-fitting once you drag the chart up or down.
    const el = box.current;
    let downY: number | null = null;
    const onDown = (e: MouseEvent) => { downY = e.clientY; };
    const onMove = (e: MouseEvent) => {
      if (downY === null || Math.abs(e.clientY - downY) < 4) return;
      chart.priceScale("right").applyOptions({ autoScale: false });
      downY = null;
    };
    const onUp = () => { downY = null; };
    el.addEventListener("mousedown", onDown);
    el.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    candleRef.current = series;
    markersRef.current = createSeriesMarkers(series, []);
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { if (r && r.from < 30) olderRef.current(); });
    return () => { el.removeEventListener("mousedown", onDown); el.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); chart.remove(); chartRef.current = null; candleRef.current = null; lineRefs.current = []; };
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
      <div ref={box} className="chart" />
      <a className="brand-logo" href="https://www.pueanalytics.com" target="_blank" rel="noreferrer" title="PUE Analytics">
        <img src="/brand/pue-analytics.svg" alt="PUE Analytics" />
      </a>
      <button className="autofit" title="Fit prices to the screen again (or double-click the price scale)"
        onClick={() => chartRef.current?.priceScale("right").applyOptions({ autoScale: true })}>Auto</button>
    </>
  );
}
