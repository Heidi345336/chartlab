import { ChartGuard } from "./ChartGuard";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TIMEFRAME_SECONDS, type Candle, type IndicatorResult, type IndicatorSpec, type NewsEvent, type Timeframe } from "@chartlab/contract";
import { api, type SymbolEntry } from "./api.js";
import { Chart } from "./Chart.js";
import { bucketStart } from "@chartlab/engine";
import { pageEndOf, type PageUnit } from "./PageBar.js";

const PAGE = 3000;
const none = () => {};

/** An extra chart window with its own symbol and timeframe. Shares the indicators of the main chart. */
export function MiniPane({ symbols, initialSymbol, initialTf, specs, showNews, page = null, replayEnd = null }: {
  symbols: SymbolEntry[]; initialSymbol: string; initialTf: Timeframe; specs: IndicatorSpec[]; showNews: boolean;
  /** When set, this chart shows only that day, week or month (page mode). */
  page?: { start: number; unit: PageUnit } | null;
  /** Replay: show only bars that closed by this time (null when this chart is not replaying). */
  replayEnd?: number | null;
}) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [tf, setTf] = useState<Timeframe>(initialTf);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [indicators, setIndicators] = useState<IndicatorResult[]>([]);
  const [news, setNews] = useState<NewsEvent[]>([]);
  const loading = useRef(false);
  const indSeq = useRef(0);
  /** Only the newest candle request may set the bars (an older, slower answer must not overwrite it). */
  const loadSeq = useRef(0);
  const current = symbols.find((s) => s.symbol === symbol);

  useEffect(() => { if (current && !current.timeframes.includes(tf)) setTf(current.timeframes[0] ?? "H1"); }, [current, tf]);
  const [fitSeq, setFitSeq] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  useEffect(() => {
    if (!symbol) return;
    if (page) {
      const end = pageEndOf(page.start, page.unit, (t, u) => bucketStart(t, u));
      const limit = Math.ceil((end - page.start) / TIMEFRAME_SECONDS[tf]) + 10;
      const seq = ++loadSeq.current;
      api.candles(symbol, tf, limit, end - 1).then((r) => {
        if (seq !== loadSeq.current) return;
        setResetKey((k) => k + 1); setCandles(r.candles.filter((c) => c.time >= page.start && c.time < end)); setHasMore(false); setFitSeq((n) => n + 1);
      }).catch(none);
      return;
    }
    // In a replay, load the bars around the replay time, not the latest ones.
    const seq = ++loadSeq.current;
    const to = replayEnd !== null ? replayEnd + TIMEFRAME_SECONDS[tf] * 500 : undefined;
    api.candles(symbol, tf, PAGE, to).then((r) => { if (seq !== loadSeq.current) return; setResetKey((k) => k + 1); setCandles(r.candles); setHasMore(r.hasMore); }).catch(none);
  }, [symbol, tf, page?.start, page?.unit]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const last = candles[candles.length - 1];
    if (!last) return;
    const seq = ++indSeq.current;
    api.indicators({ symbol, timeframe: tf, limit: candles.length, to: last.time, specs }).then((r) => { if (seq === indSeq.current) setIndicators(r); }).catch(none);
  }, [candles, specs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const first = candles[0], last = candles[candles.length - 1];
    if (!first || !last || !showNews) { setNews([]); return; }
    api.news(symbol, first.time, last.time + TIMEFRAME_SECONDS[tf]).then(setNews).catch(() => setNews([]));
  }, [candles, showNews]); // eslint-disable-line react-hooks/exhaustive-deps
  const older = useCallback(() => {
    const first = candles[0];
    if (!hasMore || !first || loading.current) return;
    loading.current = true;
    api.candles(symbol, tf, PAGE, first.time - 1).then((r) => { setCandles((c) => [...r.candles, ...c]); setHasMore(r.hasMore); })
      .catch(none).finally(() => { loading.current = false; });
  }, [candles, hasMore, symbol, tf]);

  // Replay: make sure bars up to the replay time are loaded, then hide everything after it.
  const replayActive = replayEnd !== null;
  useEffect(() => {
    if (!replayActive || replayEnd === null || page) return;
    const first = candles[0], last = candles[candles.length - 1];
    if (first && last && replayEnd >= first.time && replayEnd <= last.time + TIMEFRAME_SECONDS[tf]) return;
    const seq = ++loadSeq.current;
    api.candles(symbol, tf, PAGE, replayEnd + TIMEFRAME_SECONDS[tf] * 500).then((r) => { if (seq !== loadSeq.current) return; setResetKey((k) => k + 1); setCandles(r.candles); setHasMore(r.hasMore); }).catch(none);
  }, [replayActive, replayEnd === null ? 0 : Math.floor(replayEnd / 86400), symbol, tf]); // eslint-disable-line react-hooks/exhaustive-deps
  // Starting or stopping a replay re-centres this chart on the latest visible bar.
  useEffect(() => { setResetKey((k) => k + 1); }, [replayActive]);
  const step = TIMEFRAME_SECONDS[tf];
  const shown = useMemo(() => (replayEnd === null ? candles : candles.filter((c) => c.time + step <= replayEnd)), [candles, replayEnd, step]);

  return (
    <div className="pane">
      <div className="pane-head">
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>{symbols.map((s) => <option key={s.symbol}>{s.symbol}</option>)}</select>
        <select value={tf} onChange={(e) => setTf(e.target.value as Timeframe)}>{(current?.timeframes ?? []).map((t) => <option key={t}>{t}</option>)}</select>
      </div>
      <ChartGuard label={`${symbol} ${tf}`} resetKey={`${symbol}|${tf}|${resetKey}`}><Chart candles={shown} replaying={replayActive} indicators={indicators} specs={specs} trades={[]} selectedTrade={null} onNeedOlder={older} focus={null}
        tool="cursor" drawings={[]} onCreateDrawing={none} onChangeDrawing={none} selectedDrawing={null} onSelectDrawing={none}
        barSeconds={TIMEFRAME_SECONDS[tf]} news={news} fitSeq={page ? fitSeq : 0} resetKey={resetKey} /></ChartGuard>
    </div>
  );
}
