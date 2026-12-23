import { ChartGuard } from "./ChartGuard";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TIMEFRAME_SECONDS, type NewsEvent, type BacktestResult, type BotInfo, type Candle, type IndicatorResult, type IndicatorSpec, type Timeframe, type Trade } from "@chartlab/contract";
import { api, type SymbolEntry } from "./api.js";
import { Chart } from "./Chart.js";
import type { Drawing } from "./drawings.js";
import { DrawingProps } from "./DrawingProps.js";
import { useReplay } from "./useReplay.js";
import { ReplayBar } from "./ReplayBar.js";
import { MiniPane } from "./MiniPane.js";
import { PageBar, type PageUnit } from "./PageBar.js";
import { drives, type ChartTarget } from "./ChartTarget.js";
import { bucketStart } from "@chartlab/engine";
import { ToolRail, type Tool } from "./ToolRail.js";
import { IndicatorPicker } from "./IndicatorPicker.js";
import { PropertiesPanel } from "./PropertiesPanel.js";
import { DatePicker } from "./DatePicker.js";
import { newSpec } from "./indicatorCatalog.js";
import { BacktestPanel } from "./BacktestPanel.js";
import { Results } from "./Results.js";
import { PaneToggle } from "./PaneToggle.js";
import { ImportDialog } from "./ImportDialog.js";
import { loadChartProfile, saveChartProfile } from "./local/chartProfile.js";

const PAGE = 3000;

type Layout = "1" | "2" | "2v" | "3" | "4";
/** The chart this person saved in this browser, read once when the app opens. */
const savedProfile = loadChartProfile();

export function App() {
  const [symbols, setSymbols] = useState<SymbolEntry[]>([]);
  const [symbol, setSymbol] = useState<string>(savedProfile?.symbol ?? "");
  const [tf, setTf] = useState<Timeframe>(savedProfile?.tf ?? "H1");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [resetKey, setResetKey] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [specs, setSpecs] = useState<IndicatorSpec[]>(savedProfile?.specs ?? [
    { id: "ema20", kind: "EMA", period: 20, color: "#f0b90b" },
    { id: "ema50", kind: "EMA", period: 50, color: "#4f8cff" },
  ]);
  const [indicators, setIndicators] = useState<IndicatorResult[]>([]);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [selected, setSelected] = useState<Trade | null>(null);
  const [focus, setFocus] = useState<{ time: number; seq: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [wide, setWide] = useState(false);
  const [sideOpen, setSideOpen] = useState(true);
  const [layout, setLayout] = useState<Layout>(() => (localStorage.getItem("chartlab.layout") as Layout | null) ?? "1");
  useEffect(() => { localStorage.setItem("chartlab.layout", layout); }, [layout]);
  const paneCount = layout === "2v" ? 2 : Number(layout);
  // Page mode: only one day / week / month of bars is on the chart.
  const [page, setPage] = useState<{ start: number; unit: PageUnit } | null>(null);
  /** Page of the second chart (two-chart layouts), and which chart(s) the page buttons move. */
  // Pages of charts 2, 3 and 4 (page mode), each moved by the page bar when the chart toggle includes it.
  const [miniPages, setMiniPages] = useState<({ start: number; unit: PageUnit } | null)[]>([null, null, null]);
  const [pageTarget, setPageTarget] = useState<ChartTarget>("all");
  const [fitSeq, setFitSeq] = useState(0);
  const pageOn = useRef(false);
  pageOn.current = page !== null;
  const toggleFull = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); };
  const [showPicker, setShowPicker] = useState(false);
  const [selectedSpec, setSelectedSpec] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set(savedProfile?.hidden ?? []));
  const [tool, setTool] = useState<Tool>("cursor");
  const [drawingsBySymbol, setDrawingsBySymbol] = useState<Record<string, Drawing[]>>(savedProfile?.drawingsBySymbol ?? {});
  const [railWide, setRailWide] = useState(true);
  const [resultsOpen, setResultsOpen] = useState(true);
  const [botInfo, setBotInfo] = useState<BotInfo | undefined>(undefined);
  const [rulesOpen, setRulesOpen] = useState(true);
  // Tick boxes beside the bot's rules: only a checklist for the trader, nothing reads them.
  const [ruleTicks, setRuleTicks] = useState<ReadonlySet<number>>(new Set());
  const [gotoDate, setGotoDate] = useState("");
  const [news, setNews] = useState<NewsEvent[]>([]);
  const [showNews, setShowNews] = useState(savedProfile?.showNews ?? true);
  // "Save chart": keeps this chart (symbol, timeframe, indicators, drawings) in this browser for the next visit.
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const saveChart = () => {
    try {
      saveChartProfile({ symbol, tf, specs, hidden: [...hidden], drawingsBySymbol, showNews, saved: Date.now() });
      setSavedAt(Date.now());
    } catch { setError("Could not save the chart: this browser's storage is full or blocked."); }
  };
  useEffect(() => {
    if (savedAt === null) return;
    const t = window.setTimeout(() => setSavedAt(null), 2000);
    return () => window.clearTimeout(t);
  }, [savedAt]);
  // "Bot entries" indicator: a bot's trades on this symbol, drawn with the position tool.
  const [entries, setEntries] = useState<{ symbol: string; botName: string; trades: Trade[]; busy: boolean } | null>(null);
  const loadingOlder = useRef(false);
  const indSeq = useRef(0);
  const drawings = drawingsBySymbol[symbol] ?? [];
  const [selDrawing, setSelDrawing] = useState<string | null>(null);
  const setDrawings = useCallback((f: (d: Drawing[]) => Drawing[]) => setDrawingsBySymbol((all) => ({ ...all, [symbol]: f(all[symbol] ?? []) })), [symbol]);
  const deleteDrawing = useCallback((id: string | null) => { if (id) { setDrawings((ds) => ds.filter((x) => x.id !== id)); setSelDrawing(null); } }, [setDrawings]);
  // Replay costs follow the backtest defaults for this price level.
  const lastClose = candles[candles.length - 1]?.close ?? 0;
  const replayCosts = lastClose < 20 ? { spread: 0.0001, commission: 0.00007 } : { spread: lastClose < 500 ? 0.02 : 0.2, commission: lastClose < 500 ? 0.01 : 0.06 };
  const loadNewer = useCallback(() => {
    const last = candles[candles.length - 1];
    // Page mode shows one page only: replay stops at its end rather than adding the bars after it.
    if (!last || loadingOlder.current || pageOn.current) return;
    loadingOlder.current = true;
    api.candles(symbol, tf, PAGE, last.time + PAGE * TIMEFRAME_SECONDS[tf])
      .then((r) => setCandles((cur) => { const end = cur[cur.length - 1]?.time ?? 0; const add = r.candles.filter((c) => c.time > end); return add.length ? [...cur, ...add] : cur; }))
      .catch(() => {}).finally(() => { loadingOlder.current = false; });
  }, [candles, symbol, tf]);
  const replay = useReplay(candles, replayCosts, loadNewer);
  const rp = replay.s;
  const posOpen = rp.pos !== null;
  useEffect(() => { if (posOpen) setRuleTicks(new Set()); }, [posOpen]);
  useEffect(() => { setRuleTicks(new Set()); }, [botInfo?.id]);
  const [pendingStart, setPendingStart] = useState<number | null>(null);
  useEffect(() => { if (pendingStart !== null) { replay.start(pendingStart); setPendingStart(null); } }, [candles, pendingStart]); // eslint-disable-line react-hooks/exhaustive-deps
  // Replay drives the charts the Chart 1 / Both / Chart 2 toggle picks (two-chart layouts).
  const replayMain = paneCount < 2 || drives(pageTarget, 1);
  const shownCandles = useMemo(() => (rp.active && replayMain ? candles.slice(0, rp.cut + 1) : candles), [rp.active, replayMain, rp.cut, candles]);
  /** End of the replay's current bar: the second chart shows only bars closed by then. */
  const replayEnd = rp.active && paneCount >= 2 && candles[rp.cut] ? candles[rp.cut]!.time + TIMEFRAME_SECONDS[tf] : null;
  const orderLines = rp.pos ? [
    { id: "entry", price: rp.pos.entryPrice, color: "#9aa0ac", label: `${rp.pos.side === "long" ? "Long" : "Short"} entry`, draggable: false },
    { id: "sl", price: rp.pos.sl, color: "#ef5350", label: "SL · drag", draggable: true },
    ...(rp.pos.tp !== null ? [{ id: "tp", price: rp.pos.tp, color: "#26a69a", label: "TP · drag", draggable: true }] : []),
  ] : [];
  const visibleSpecs = useMemo(() => specs.filter((s) => !hidden.has(s.id)), [specs, hidden]);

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
    setResetKey((k) => k + 1);
    setCandles(r.candles);
    setHasMore(r.hasMore);
    return r.candles;
  }, [symbol, tf]);

  useEffect(() => {
    setError(null);
    if (pageOn.current) return; // page mode loads its own bars
    loadCandles().catch((e: unknown) => setError(msg(e)));
  }, [loadCandles]);

  // Indicators follow the loaded window.
  useEffect(() => {
    const last = candles[candles.length - 1];
    if (!symbol || !last) { setIndicators([]); return; }
    // Only the newest request may update the chart: an older, slower one (e.g. from before a timeframe switch) is dropped.
    const seq = ++indSeq.current;
    api.indicators({ symbol, timeframe: tf, limit: candles.length, to: last.time, specs: visibleSpecs })
      .then((r) => { if (seq === indSeq.current) setIndicators(r); }).catch((e: unknown) => setError(msg(e)));
  }, [candles, specs, hidden, symbol, tf]); // eslint-disable-line react-hooks/exhaustive-deps

  const undoDrawing = useCallback(() => setDrawingsBySymbol((d) => ({ ...d, [symbol]: (d[symbol] ?? []).slice(0, -1) })), [symbol]);
  const clearDrawings = useCallback(() => {
    const n = drawingsBySymbol[symbol]?.length ?? 0;
    if (n && window.confirm(`Remove all ${n} drawing${n > 1 ? "s" : ""} from ${symbol}?`)) setDrawingsBySymbol((d) => ({ ...d, [symbol]: [] }));
  }, [drawingsBySymbol, symbol]);

  const selRef = useRef(selDrawing);
  selRef.current = selDrawing;
  const replayRef = useRef(replay);
  replayRef.current = replay;
  // Keyboard shortcuts (ignored while typing in a box).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undoDrawing(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if ((k === "delete" || k === "backspace") && selRef.current) { e.preventDefault(); deleteDrawing(selRef.current); return; }
      if (pageRef.current.on && (k === "arrowleft" || k === "arrowright")) { e.preventDefault(); (k === "arrowleft" ? pageRef.current.pagePrev : pageRef.current.pageNext)(); return; }
      if (replayRef.current.s.active) {
        if (k === " ") { e.preventDefault(); replayRef.current.setPlaying(!replayRef.current.s.playing); return; }
        if (k === "arrowright") { e.preventDefault(); (document.querySelector(".replay-bar .rp-next") as HTMLButtonElement | null)?.click(); return; }
        if (k === "b") { replayRef.current.order("long"); return; }
        if (k === "s") { replayRef.current.order("short"); return; }
      }
      if (k === "escape") { setTool("cursor"); setSelDrawing(null); }
      else if (k === "v") setTool("cursor");
      else if (k === "h") setTool("hline");
      else if (k === "t") setTool("trend");
      else if (k === "l") setTool("long");
      else if (k === "s" && !replayRef.current.s.active) setTool("short");
      else if (k === "n") setShowNews((s) => !s);
      else if (k === "w") setWide((w) => !w);
      else if (k === "p") setSideOpen((o) => !o);
      else if (k === "f") toggleFull();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undoDrawing, deleteDrawing]);

  // News for the loaded bars.
  useEffect(() => {
    const first = candles[0], last = candles[candles.length - 1];
    if (!symbol || !first || !last || !showNews) { setNews([]); return; }
    api.news(symbol, first.time, last.time + TIMEFRAME_SECONDS[tf]).then(setNews).catch(() => setNews([]));
  }, [candles, symbol, tf, showNews]);

  const pageEnd = (start: number, unit: PageUnit) => bucketStart(start + (unit === "MN1" ? 32 : unit === "W1" ? 7.5 : 1.5) * 86400, unit);
  useEffect(() => {
    if (!page || !symbol) return;
    const end = pageEnd(page.start, page.unit);
    const limit = Math.ceil((end - page.start) / TIMEFRAME_SECONDS[tf]) + 10;
    api.candles(symbol, tf, limit, end - 1).then((r) => {
      setResetKey((k) => k + 1);
      setCandles(r.candles.filter((c) => c.time >= page.start && c.time < end));
      setHasMore(false);
      setFitSeq((n) => n + 1);
    }).catch((e: unknown) => setError(msg(e)));
  }, [page, symbol, tf]);
  const twoPages = paneCount >= 2;
  const movesMain = !twoPages || drives(pageTarget, 1);
  /** Index k of miniPages is chart k + 2. */
  const movesMini = (k: number) => k + 2 <= paneCount && drives(pageTarget, k + 2);
  type Pg = { start: number; unit: PageUnit };
  const applyPage = (f: (p: Pg) => Pg) => {
    if (movesMain) setPage((p) => (p ? f(p) : p));
    setMiniPages((ps) => ps.map((p, k) => (p && movesMini(k) ? f(p) : p)));
  };
  const openPage = (t: number, unit: PageUnit) => {
    const pg = { start: bucketStart(t, unit), unit };
    if (!page) { setPage(pg); setMiniPages((ps) => ps.map((p, k) => (k + 2 <= paneCount ? pg : p))); return; }
    if (movesMain) setPage(pg);
    setMiniPages((ps) => ps.map((p, k) => (movesMini(k) ? pg : p)));
  };
  const pagePrev = () => applyPage((p) => ({ ...p, start: bucketStart(p.start - 1, p.unit) }));
  const pageNext = () => applyPage((p) => ({ ...p, start: pageEnd(p.start, p.unit) }));
  const firstMini = miniPages.findIndex((p, k) => p && movesMini(k));
  const shownPage = movesMain || firstMini < 0 ? page : miniPages[firstMini]!;
  // A second chart that appears (or is still unpaged) while page mode is on joins it at the main chart's page.
  useEffect(() => {
    if (page && miniPages.some((p, k) => !p && k + 2 <= paneCount)) setMiniPages((ps) => ps.map((p, k) => (!p && k + 2 <= paneCount ? page : p)));
  }, [page, miniPages, paneCount]);
  const pageRef = useRef({ pagePrev, pageNext, on: false });
  pageRef.current = { pagePrev, pageNext, on: page !== null };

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

  /** Scrolls to a time, loading the bars around it if needed. */
  const showTime = useCallback(async (t: number) => {
    const first = candles[0]?.time ?? Infinity, last = candles[candles.length - 1]?.time ?? -Infinity;
    try {
      if (t < first || t > last) await loadCandles(t + TIMEFRAME_SECONDS[tf] * 200);
      setFocus((f) => ({ time: t, seq: (f?.seq ?? 0) + 1 }));
    } catch (e) { setError(msg(e)); }
  }, [candles, loadCandles, tf]);

  /** Runs a built-in bot over the whole M5 history of this symbol and draws its trades as positions. */
  const showBotEntries = useCallback(async (botId: string) => {
    const sym = symbol;
    try {
      const bot = (await api.bots()).find((b) => b.id === botId);
      if (!bot || !sym) return;
      setEntries({ symbol: sym, botName: bot.name, trades: [], busy: true });
      const price = candles[candles.length - 1]?.close ?? null;
      const costs = price !== null && price < 20
        ? { useBarSpread: false, fixedSpread: 0.0001, commission: 0.00007, slippage: 0 }
        : { useBarSpread: true, fixedSpread: 0.3, commission: 0.06, slippage: 0 };
      const r = await api.runBacktest({ symbol: sym, timeframe: "M5", botId: bot.id, inputs: bot.inputs, costs });
      setEntries({ symbol: sym, botName: bot.name, trades: r.trades, busy: false });
    } catch (e) { setEntries(null); setError(msg(e)); }
  }, [symbol, candles]);

  const onResult = (r: BacktestResult) => {
    setResult(r);
    setSelected(null);
    if (r.request.symbol !== symbol) setSymbol(r.request.symbol);
    if (r.request.timeframe !== tf) setTf(r.request.timeframe);
  };

  return (
    <div className="app">
      <header className="toolbar">
        <span className="brand"><img src="/brand/pue-symbol.svg" alt="" />ChartLab</span>
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)} title="Symbol">
          {symbols.length === 0 && <option value="">No data yet</option>}
          {symbols.map((s) => <option key={s.symbol} value={s.symbol}>{s.symbol}</option>)}
        </select>
        <div className="tfs">
          {(current?.timeframes ?? []).map((t) => (
            <button key={t} className={t === tf ? "on" : ""} onClick={() => setTf(t)}>{t}</button>
          ))}
        </div>
        <div className="goto">Go to
          <DatePicker value={gotoDate} placeholder="Date" onChange={(v) => {
            setGotoDate(v);
            if (!v) return;
            const t = Date.parse(`${v}T00:00:00Z`) / 1000;
            loadCandles(t + TIMEFRAME_SECONDS[tf] * 200).then(() => setFocus((f) => ({ time: t, seq: (f?.seq ?? 0) + 1 }))).catch((er: unknown) => setError(msg(er)));
          }} />
        </div>
        <button onClick={() => loadCandles().catch((e: unknown) => setError(msg(e)))}>Latest</button>
        <button className={`replay-btn ${page ? "on" : ""}`} title="Page: show only one week (or day or month) at a time"
          onClick={() => { if (page) { setPage(null); setMiniPages([null, null, null]); loadCandles().catch((e: unknown) => setError(msg(e))); } else { replay.stop(); openPage(gotoDate ? Date.parse(`${gotoDate}T00:00:00Z`) / 1000 : candles[candles.length - 1]?.time ?? Date.now() / 1000, "W1"); } }}>▦ Page</button>
        <button className={`replay-btn ${rp.active || tool === "replay" ? "on" : ""}`} title="Replay: click it, then click any bar on the chart to replay from there"
          onClick={() => { if (rp.active) replay.stop(); else setTool(tool === "replay" ? "cursor" : "replay"); }}>⏪ {rp.active ? "Stop replay" : "Replay"}</button>
        <button className="ind-btn" onClick={() => setShowPicker(true)}>
          <svg viewBox="0 0 24 24"><path d="M3 17l5-6 4 4 8-9" /></svg>Indicators
        </button>
        <span className="spacer" />
        <button className="about-btn" onClick={() => setShowAbout(true)}>About</button>
        <button onClick={() => setShowImport(true)}>Import data</button>
        <button className={`save-btn ${savedAt !== null ? "done" : ""}`} disabled={!symbol} onClick={saveChart}
          title="Save this chart in this browser: symbol, timeframe, indicators and drawings. It opens the same way next time. Nothing is sent anywhere.">
          {savedAt !== null ? "✓ Saved" : "Save chart"}
        </button>
      </header>

      {error && <div className="error" onClick={() => setError(null)}>{error} <span>(click to close)</span></div>}

      <main className={`main ${wide ? "wide-chart" : ""}`}>
        <ToolRail tool={tool} onTool={setTool} drawings={drawings.length}
          onClearDrawings={clearDrawings} onUndo={undoDrawing}
          specs={specs} selectedId={selectedSpec} onSelect={(id) => { setSelectedSpec(id); setSelDrawing(null); }} hidden={hidden}
          onToggleHidden={(id) => setHidden((h) => { const n = new Set(h); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
          expanded={railWide} onToggleExpanded={() => setRailWide(!railWide)}
          showNews={showNews} onToggleNews={() => setShowNews(!showNews)} />
        <section className={`chart-wrap layout-${layout}`}>
          <div className="pane main-pane">
          {paneCount > 1 && <div className="pane-head main-label" title="The top bar controls this chart">{symbol} {tf}</div>}
          {symbols.length === 0
            ? <div className="empty">No market data yet. Click <b>Import data</b> to load a CSV.</div>
            : <ChartGuard label={`${symbol} ${tf}`} resetKey={`${symbol}|${tf}|${resetKey}`}><Chart onReplayPick={(t) => { setTool("cursor"); replay.start(t); }} fitSeq={page ? fitSeq : 0} resetKey={resetKey} candles={shownCandles} replaying={rp.active} orderLines={orderLines} onOrderLine={replay.moveLine} indicators={indicators} specs={visibleSpecs}
                news={news} tool={tool} drawings={drawings} barSeconds={TIMEFRAME_SECONDS[tf]} selectedDrawing={selDrawing} onSelectDrawing={(id) => { setSelDrawing(id); if (id) setSelectedSpec(null); }}
                onCreateDrawing={(d) => { setDrawings((ds) => [...ds, d]); setTool("cursor"); setSelDrawing(d.id); setSelectedSpec(null); }}
                onChangeDrawing={(d) => setDrawings((ds) => ds.map((x) => (x.id === d.id ? d : x)))} trades={rp.active ? rp.trades : result && result.request.symbol === symbol && result.request.timeframe === tf ? result.trades : []}
                setups={!rp.active && result && result.request.symbol === symbol && result.request.timeframe === tf ? result.setups ?? [] : []}
                positions={entries && entries.symbol === symbol ? entries.trades : []}
                selectedTrade={selected} onNeedOlder={loadOlder} focus={focus} /></ChartGuard>}
          {entries && entries.symbol === symbol && (
            <div className="entries-chip" title="Each bot trade as lines: grey = entry, red dashed = stop, green dashed = target, from entry to exit.">
              {entries.busy ? `Finding ${entries.botName} entries…` : `${entries.botName} entries · ${entries.trades.length} trades`}
              <button onClick={() => setEntries(null)} title="Remove from the chart">×</button>
            </div>
          )}
          {botInfo?.rules && botInfo.rules.length > 0 && (
            <div className={`rules-panel ${rulesOpen ? "" : "closed"}`}>
              <button className="rules-head" title={rulesOpen ? "Hide the setup rules" : "Show the setup rules"} onClick={() => setRulesOpen((o) => !o)}>
                {botInfo.name} rules {rulesOpen ? "▴" : "▾"}
              </button>
              {rulesOpen && <>
                <ol className="rules-list">{botInfo.rules.map((r, k) => (
                  <li key={k} className={ruleTicks.has(k) ? "ticked" : ""}>
                    <label><input type="checkbox" checked={ruleTicks.has(k)} onChange={() => setRuleTicks((t) => { const n = new Set(t); if (n.has(k)) n.delete(k); else n.add(k); return n; })} />
                      <span>{r}</span></label>
                  </li>))}
                </ol>
                <div className="rules-foot">
                  <span>{ruleTicks.size}/{botInfo.rules.length} ticked</span>
                  <button title="Untick every rule" onClick={() => setRuleTicks(new Set())}>Clear</button>
                </div>
              </>}
            </div>
          )}
          {symbols.length > 0 && <div className="chart-corner">
            <select className="layout-pick" value={layout} title="Chart windows" onChange={(e) => setLayout(e.target.value as Layout)}>
              <option value="1">▢ 1 chart</option><option value="2">◫ 2 side by side</option><option value="2v">⬒ 2 stacked</option><option value="3">◫ 3 charts</option><option value="4">⊞ 4 charts</option>
            </select>
            <button className={wide ? "on" : ""} title={wide ? "Show the side panels (W)" : "Widescreen: hide the side panels (W)"} onClick={() => setWide((w) => !w)}>
              <svg viewBox="0 0 24 24">{wide ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</svg>
            </button>
            <button title="Full screen (F)" onClick={toggleFull}><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 9h4M7 9v3M17 15h-4M17 15v-3" /></svg></button>
          </div>}
          {page && shownPage && <PageBar start={shownPage.start} unit={shownPage.unit} bars={candles.length} onUnit={(u) => openPage(shownPage.start, u)}
            onPrev={pagePrev} onNext={pageNext} onDate={(t) => openPage(t, shownPage.unit)}
            {...(twoPages ? { target: pageTarget, onTarget: setPageTarget, charts: paneCount } : {})}
            onExit={() => { setPage(null); setMiniPages([null, null, null]); loadCandles().catch((e: unknown) => setError(msg(e))); }} />}
          {rp.active && <ReplayBar r={replay} time={candles[rp.cut]?.time} {...(paneCount >= 2 ? { target: pageTarget, onTarget: setPageTarget, charts: paneCount } : {})}
            onRepick={() => { replay.stop(); setTool("replay"); }} onRestart={(t) => {
            loadCandles(t + TIMEFRAME_SECONDS[tf] * 200).then(() => setPendingStart(t)).catch((er: unknown) => setError(msg(er)));
          }} />}
          </div>
          {symbols.length > 0 && Array.from({ length: paneCount - 1 }, (_, k) => {
            const alt = symbols.filter((x) => x.symbol !== symbol);
            const sym = (k % 2 === 0 ? alt[0] : symbols.find((x) => x.symbol === symbol))?.symbol ?? symbol;
            const tfs: Timeframe[] = ["H4", "D1", "M15"];
            return <MiniPane key={k} symbols={symbols} initialSymbol={sym} initialTf={k === 0 ? tf : tfs[k - 1] ?? "H4"} specs={visibleSpecs} showNews={showNews} page={page ? miniPages[k] ?? null : null} replayEnd={drives(pageTarget, k + 2) ? replayEnd : null} />;
          })}
        </section>
        <aside className={`side ${sideOpen ? "" : "collapsed"}`}>
          <PaneToggle className="side-toggle" dir={sideOpen ? "right" : "left"} title={sideOpen ? "Hide this panel (P)" : "Show the panel (P)"} onClick={() => setSideOpen((o) => !o)} />
          {sideOpen && <>
          {drawings.find((d) => d.id === selDrawing)
            ? <DrawingProps d={drawings.find((d) => d.id === selDrawing)!} onChange={(d) => setDrawings((ds) => ds.map((x) => (x.id === d.id ? d : x)))} onDelete={() => deleteDrawing(selDrawing)} />
            : <PropertiesPanel spec={specs.find((s) => s.id === selectedSpec) ?? null}
            onChange={(s) => setSpecs((all) => all.map((x) => (x.id === s.id ? s : x)))}
            onRemove={() => { setSpecs((all) => all.filter((x) => x.id !== selectedSpec)); setSelectedSpec(null); }} />}
          <BacktestPanel symbol={symbol} lastPrice={candles[candles.length - 1]?.close ?? null} timeframe={tf} onResult={onResult} onError={setError} onBot={setBotInfo} />
          </>}
        </aside>
      </main>

      {result && <Results result={result} selected={selected} onSelect={(t) => void showTrade(t)} onSetup={(t) => void showTime(t)} open={resultsOpen} onToggle={() => setResultsOpen((o) => !o)} />}
      {showAbout && (
        <div className="modal-bg" onClick={() => setShowAbout(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>ChartLab</h3>
            <p>A free charting and backtesting tool by <a href="https://www.pueanalytics.com" target="_blank" rel="noreferrer">Pue Analytics</a>.</p>
            <h4>About Pue Analytics</h4>
            <p>Pue Analytics makes reporting software that anyone can use. You connect the database you already have, drag the fields you want to see, and share a live report: dashboards, tables, maps and printed pages, all in the browser. Your data stays in your own database.</p>
            <p>ChartLab is the first of our free tools for traders. We will be releasing more free trading tools for the public.</p>
            <p className="hint">Your saved chart, imported data and bots are kept in your own browser. Click <b>Save chart</b> (top right) to keep your chart for next time.</p>
            <p className="hint">Open-source components: chart drawing uses the Lightweight Charts™ library by <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView</a> (Apache 2.0).</p>
            <div className="row"><button onClick={() => setShowAbout(false)}>Close</button></div>
          </div>
        </div>
      )}
      {showPicker && <IndicatorPicker onClose={() => setShowPicker(false)}
        extras={[{ id: "pullback-5m", name: "ICY revised entries", short: "Positions", description: "Every ICY revised trade on this symbol as lines: entry (grey), stop (red) and target (green), from entry to exit. Uses the bot's current rules on the 5m; view on any timeframe." }]}
        onPickExtra={(id) => { setShowPicker(false); void showBotEntries(id); }}
        onPick={(e) => {
        const s = newSpec(e, specs);
        setSpecs((all) => [...all, s]);
        setSelectedSpec(s.id);
        setShowPicker(false);
      }} />}
      {showImport && <ImportDialog onClose={() => setShowImport(false)} onImported={(s) => { setShowImport(false); void loadSymbols().then(() => setSymbol(s)); }} />}
    </div>
  );
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
