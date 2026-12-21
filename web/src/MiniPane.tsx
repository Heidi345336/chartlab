import { useCallback, useEffect, useRef, useState } from "react";
import { TIMEFRAME_SECONDS, type Candle, type IndicatorResult, type IndicatorSpec, type NewsEvent, type Timeframe } from "@chartlab/contract";
import { api, type SymbolEntry } from "./api.js";
import { Chart } from "./Chart.js";

const PAGE = 3000;
const none = () => {};

/** An extra chart window with its own symbol and timeframe. Shares the indicators of the main chart. */
export function MiniPane({ symbols, initialSymbol, initialTf, specs, showNews }: {
  symbols: SymbolEntry[]; initialSymbol: string; initialTf: Timeframe; specs: IndicatorSpec[]; showNews: boolean;
}) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [tf, setTf] = useState<Timeframe>(initialTf);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [indicators, setIndicators] = useState<IndicatorResult[]>([]);
  const [news, setNews] = useState<NewsEvent[]>([]);
  const loading = useRef(false);
  const indSeq = useRef(0);
  const current = symbols.find((s) => s.symbol === symbol);

  useEffect(() => { if (current && !current.timeframes.includes(tf)) setTf(current.timeframes[0] ?? "H1"); }, [current, tf]);
  useEffect(() => {
    if (!symbol) return;
    api.candles(symbol, tf, PAGE).then((r) => { setCandles(r.candles); setHasMore(r.hasMore); }).catch(none);
  }, [symbol, tf]);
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

  return (
    <div className="pane">
      <div className="pane-head">
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>{symbols.map((s) => <option key={s.symbol}>{s.symbol}</option>)}</select>
        <select value={tf} onChange={(e) => setTf(e.target.value as Timeframe)}>{(current?.timeframes ?? []).map((t) => <option key={t}>{t}</option>)}</select>
      </div>
      <Chart candles={candles} indicators={indicators} specs={specs} trades={[]} selectedTrade={null} onNeedOlder={older} focus={null}
        tool="cursor" drawings={[]} onCreateDrawing={none} onChangeDrawing={none} selectedDrawing={null} onSelectDrawing={none}
        barSeconds={TIMEFRAME_SECONDS[tf]} news={news} />
    </div>
  );
}
