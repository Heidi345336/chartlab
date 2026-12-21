import { useCallback, useEffect, useRef, useState } from "react";
import { TIMEFRAME_SECONDS, type BacktestResult, type Candle, type IndicatorResult, type IndicatorSpec, type Timeframe, type Trade } from "@chartlab/contract";
import { api, type SymbolEntry } from "./api.js";
import { Chart } from "./Chart.js";
import { IndicatorPanel } from "./IndicatorPanel.js";
import { BacktestPanel } from "./BacktestPanel.js";
import { Results } from "./Results.js";
import { ImportDialog } from "./ImportDialog.js";

const PAGE = 3000;

export function App() {
  const [symbols, setSymbols] = useState<SymbolEntry[]>([]);
  const [symbol, setSymbol] = useState<string>("");
  const [tf, setTf] = useState<Timeframe>("H1");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [specs, setSpecs] = useState<IndicatorSpec[]>([
    { id: "ema20", kind: "EMA", period: 20, color: "#f0b90b" },
    { id: "ema50", kind: "EMA", period: 50, color: "#4f8cff" },
  ]);
  const [indicators, setIndicators] = useState<IndicatorResult[]>([]);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [selected, setSelected] = useState<Trade | null>(null);
  const [focus, setFocus] = useState<{ time: number; seq: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  const loadingOlder = useRef(false);

  const loadSymbols = useCallback(async () => {
    try {
      const list = await api.symbols();
      setSymbols(list);
      setSymbol((cur) => (cur && list.some((s) => s.symbol === cur) ? cur : list[0]?.symbol ?? ""));
    } catch (e) { setError(msg(e)); }
  }, []);
  useEffect(() => { void loadSymbols(); }, [loadSymbols]);

  const current = symbols.find((s) => s.symbol === symbol);
  useEffect(() => { if (current && !current.timeframes.includes(tf)) setTf(current.timeframes[0] ?? "H1"); }, [current, tf]);

  /** Loads the newest bars (or bars ending at `to`). */
  const loadCandles = useCallback(async (to?: number) => {
    if (!symbol) return [];
    const r = await api.candles(symbol, tf, PAGE, to);
    setCandles(r.candles);
    setHasMore(r.hasMore);
    return r.candles;
  }, [symbol, tf]);

  useEffect(() => {
    setError(null);
    loadCandles().catch((e: unknown) => setError(msg(e)));
  }, [loadCandles]);

  // Indicators follow the loaded window.
  useEffect(() => {
    const last = candles[candles.length - 1];
    if (!symbol || !last) { setIndicators([]); return; }
    api.indicators({ symbol, timeframe: tf, limit: candles.length, to: last.time, specs })
      .then(setIndicators).catch((e: unknown) => setError(msg(e)));
  }, [candles, specs, symbol, tf]);

  const loadOlder = useCallback(() => {
    const first = candles[0];
    if (!hasMore || !first || loadingOlder.current) return;
    loadingOlder.current = true;
    api.candles(symbol, tf, PAGE, first.time - 1)
      .then((r) => { setCandles((cur) => [...r.candles, ...cur]); setHasMore(r.hasMore); })
      .catch((e: unknown) => setError(msg(e)))
      .finally(() => { loadingOlder.current = false; });
  }, [candles, hasMore, symbol, tf]);

  /** Shows a trade: loads the bars around it if needed, then scrolls there. */
  const showTrade = useCallback(async (t: Trade) => {
    setSelected(t);
    const first = candles[0]?.time ?? Infinity, last = candles[candles.length - 1]?.time ?? -Infinity;
    try {
      if (t.entryTime < first || t.exitTime > last) await loadCandles(t.exitTime + TIMEFRAME_SECONDS[tf] * 200);
      setFocus((f) => ({ time: t.entryTime, seq: (f?.seq ?? 0) + 1 }));
    } catch (e) { setError(msg(e)); }
  }, [candles, loadCandles, tf]);

  const onResult = (r: BacktestResult) => {
    setResult(r);
    setSelected(null);
    if (r.request.symbol !== symbol) setSymbol(r.request.symbol);
    if (r.request.timeframe !== tf) setTf(r.request.timeframe);
  };

  return (
    <div className="app">
      <header className="toolbar">
        <span className="brand">ChartLab</span>
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)} title="Symbol">
          {symbols.length === 0 && <option value="">No data yet</option>}
          {symbols.map((s) => <option key={s.symbol} value={s.symbol}>{s.symbol}</option>)}
        </select>
        <div className="tfs">
          {(current?.timeframes ?? []).map((t) => (
            <button key={t} className={t === tf ? "on" : ""} onClick={() => setTf(t)}>{t}</button>
          ))}
        </div>
        <label className="goto">Go to
          <input type="date" onChange={(e) => {
            const d = e.target.valueAsNumber;
            if (!Number.isFinite(d)) return;
            const t = d / 1000 + 86400;
            loadCandles(t + TIMEFRAME_SECONDS[tf] * 200).then(() => setFocus((f) => ({ time: t, seq: (f?.seq ?? 0) + 1 }))).catch((er: unknown) => setError(msg(er)));
          }} />
        </label>
        <button onClick={() => loadCandles().catch((e: unknown) => setError(msg(e)))}>Latest</button>
        <span className="spacer" />
        <a className="credit" href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Charts by TradingView</a>
        <button onClick={() => setShowImport(true)}>Import data</button>
      </header>

      {error && <div className="error" onClick={() => setError(null)}>{error} <span>(click to close)</span></div>}

      <main className="main">
        <section className="chart-wrap">
          {symbols.length === 0
            ? <div className="empty">No market data yet. Click <b>Import data</b> to load a CSV.</div>
            : <Chart candles={candles} indicators={indicators} specs={specs} trades={result && result.request.symbol === symbol && result.request.timeframe === tf ? result.trades : []}
                selectedTrade={selected} onNeedOlder={loadOlder} focus={focus} />}
        </section>
        <aside className="side">
          <IndicatorPanel specs={specs} onChange={setSpecs} />
          <BacktestPanel symbol={symbol} lastPrice={candles[candles.length - 1]?.close ?? null} timeframe={tf} onResult={onResult} onError={setError} />
        </aside>
      </main>

      {result && <Results result={result} selected={selected} onSelect={(t) => void showTrade(t)} />}
      {showImport && <ImportDialog onClose={() => setShowImport(false)} onImported={(s) => { setShowImport(false); void loadSymbols().then(() => setSymbol(s)); }} />}
    </div>
  );
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
