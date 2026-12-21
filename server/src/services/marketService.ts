// Business logic for market data: timeframes, windows, indicators, imports.
import { TIMEFRAMES, TIMEFRAME_SECONDS, type Candle, type CandlesResponse, type IndicatorResult, type IndicatorSpec, type SymbolInfo, type Timeframe } from "@chartlab/contract";
import { aggregate, computeIndicator, endIndex, mergeCandles, newsFor, parseCandleCsv, warmupBars } from "@chartlab/engine";
import { allNews } from "../data/newsStore.js";
import { getBaseTimeframe, listSymbols, readCandles, writeCandles } from "../data/candleStore.js";

export class UserError extends Error {}

const cache = new Map<string, Candle[]>();

export function symbols(): (SymbolInfo & { baseTimeframe: Timeframe; timeframes: Timeframe[] })[] {
  return listSymbols().map((s) => ({ ...s, timeframes: TIMEFRAMES.filter((tf) => TIMEFRAME_SECONDS[tf] >= TIMEFRAME_SECONDS[s.baseTimeframe]) }));
}

/** All candles of a symbol at a timeframe (built from the stored base timeframe, cached). */
export function series(symbol: string, tf: Timeframe): Candle[] {
  const key = `${symbol}|${tf}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const base = getBaseTimeframe(symbol);
  if (!base) throw new UserError(`No data for ${symbol}. Import it first.`);
  if (TIMEFRAME_SECONDS[tf] < TIMEFRAME_SECONDS[base]) throw new UserError(`${symbol} only has ${base} data, so ${tf} isn't available.`);
  const baseKey = `${symbol}|${base}`;
  let raw = cache.get(baseKey);
  if (!raw) { raw = readCandles(symbol); cache.set(baseKey, raw); }
  const out = tf === base ? raw : aggregate(raw, tf);
  cache.set(key, out);
  return out;
}

export function candles(symbol: string, tf: Timeframe, limit: number, to?: number): CandlesResponse {
  const all = series(symbol, tf);
  const end = endIndex(all, to);
  const start = Math.max(0, end - limit);
  return { symbol, timeframe: tf, candles: all.slice(start, end), hasMore: start > 0 };
}

const WARMUP = 1000;

export function indicators(symbol: string, tf: Timeframe, limit: number, specs: IndicatorSpec[], to?: number): IndicatorResult[] {
  const all = series(symbol, tf);
  const end = endIndex(all, to);
  const start = Math.max(0, end - limit);
  const from = Math.max(0, start - Math.max(WARMUP, warmupBars(specs, tf)));
  const window = all.slice(from, end);
  return specs.map((s) => {
    const r = computeIndicator(window, s);
    return { ...r, lines: r.lines.map((l) => ({ ...l, values: l.values.slice(start - from) })) };
  });
}

export function importCsv(symbol: string, baseTimeframe: Timeframe, text: string): SymbolInfo {
  let parsed: Candle[];
  try { parsed = parseCandleCsv(text); } catch (e) { throw new UserError(e instanceof Error ? e.message : String(e)); }
  if (parsed.length === 0) throw new UserError("No candles found in the file.");
  const existing = getBaseTimeframe(symbol) === baseTimeframe ? readCandles(symbol) : [];
  const merged = mergeCandles(existing, parsed);
  writeCandles(symbol, baseTimeframe, merged);
  for (const k of [...cache.keys()]) if (k.startsWith(`${symbol}|`)) cache.delete(k);
  return { symbol, bars: merged.length, firstTime: merged[0]!.time, lastTime: merged[merged.length - 1]!.time };
}


export function news(symbol: string, from: number, to: number) {
  return newsFor(allNews(), symbol, from, to);
}
