// In-browser implementation of the API, used by the hosted site. Same behaviour as the local server.
import { TIMEFRAMES, TIMEFRAME_SECONDS, type NewsEvent, type BacktestResult, type Candle, type Timeframe } from "@chartlab/contract";
import { aggregate, computeIndicator, endIndex, mergeCandles, newsFor, parseCandleCsv, compileBot, warmupBars } from "@chartlab/engine";
import { bots } from "@chartlab/bots";
import type { Api, SymbolEntry } from "../apiTypes.js";
import { allRuns, allSymbols, getRun, getSymbol, putRun, putSymbol } from "./db.js";
import { pack, unpack } from "./pack.js";
import type { WorkerIn, WorkerOut } from "./backtest.worker.js";

/** Hosted market data: public/data/manifest.json + one file per symbol/timeframe/year, fetched on demand. */
interface RemoteSymbol { symbol: string; baseTimeframe: Timeframe; firstTime: number; lastTime: number; chunks: Partial<Record<Timeframe, number[]>> }
let manifestP: Promise<RemoteSymbol[]> | null = null;
const manifest = () => (manifestP ??= fetch("/data/manifest.json").then((r) => (r.ok ? (r.json() as Promise<RemoteSymbol[]>) : [])).catch(() => []));

let newsP: Promise<NewsEvent[]> | null = null;
const tfsFrom = (base: Timeframe) => TIMEFRAMES.filter((t) => TIMEFRAME_SECONDS[t] >= TIMEFRAME_SECONDS[base]);
const cache = new Map<string, Candle[]>();
const chunkP = new Map<string, Promise<Candle[]>>();

function chunk(symbol: string, tf: Timeframe, year: number): Promise<Candle[]> {
  const key = `${symbol}|${tf}|${year}`;
  let p = chunkP.get(key);
  if (!p) {
    p = fetch(`/data/${encodeURIComponent(symbol)}/${tf}/${year}.bin`).then(async (r) => {
      if (!r.ok) throw new Error(`Couldn't download ${symbol} ${tf} ${year}.`);
      return unpack(new Float64Array(await r.arrayBuffer()));
    });
    p.catch(() => chunkP.delete(key));
    chunkP.set(key, p);
  }
  return p;
}

/** Hosted symbol, unless the user imported their own data under the same name. */
async function remote(symbol: string): Promise<RemoteSymbol | null> {
  if (await getSymbol(symbol)) return null;
  return (await manifest()).find((m) => m.symbol === symbol) ?? null;
}

function years(rs: RemoteSymbol, tf: Timeframe): number[] {
  const ys = rs.chunks[tf];
  if (!ys) throw new Error(`${rs.symbol} only has ${rs.baseTimeframe} data, so ${tf} isn't available.`);
  return ys;
}

/** The `count` bars ending at `to`, loading yearly files backwards as needed. */
async function remoteWindow(rs: RemoteSymbol, tf: Timeframe, count: number, to?: number): Promise<{ candles: Candle[]; hasMore: boolean }> {
  const ys = years(rs, tf);
  const endYear = to === undefined ? ys[ys.length - 1]! : new Date(to * 1000).getUTCFullYear();
  let i = ys.length - 1;
  while (i > 0 && ys[i]! > endYear) i--;
  let got: Candle[] = [];
  for (; i >= 0; i--) {
    let c = await chunk(rs.symbol, tf, ys[i]!);
    if (to !== undefined) c = c.slice(0, endIndex(c, to));
    got = [...c, ...got];
    if (got.length >= count) break;
  }
  const start = Math.max(0, got.length - count);
  return { candles: got.slice(start), hasMore: start > 0 || i > 0 };
}

/** All bars between from and to (inclusive). */
async function remoteRange(rs: RemoteSymbol, tf: Timeframe, from?: number, to?: number): Promise<Candle[]> {
  const fy = from === undefined ? -Infinity : new Date(from * 1000).getUTCFullYear();
  const ty = to === undefined ? Infinity : new Date(to * 1000).getUTCFullYear();
  const parts = await Promise.all(years(rs, tf).filter((y) => y >= fy && y <= ty).map((y) => chunk(rs.symbol, tf, y)));
  return parts.flat().filter((c) => (from === undefined || c.time >= from) && (to === undefined || c.time <= to));
}

/** Full series of an imported (browser-stored) symbol. */
async function series(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const key = `${symbol}|${tf}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const stored = await getSymbol(symbol);
  if (!stored) throw new Error(`No data for ${symbol}. Import it first.`);
  const baseKey = `${symbol}|${stored.baseTimeframe}`;
  let b = cache.get(baseKey);
  if (!b) { b = unpack(stored.data); cache.set(baseKey, b); }
  if (TIMEFRAME_SECONDS[tf] < TIMEFRAME_SECONDS[stored.baseTimeframe]) throw new Error(`${symbol} only has ${stored.baseTimeframe} data, so ${tf} isn't available.`);
  const out = tf === stored.baseTimeframe ? b : aggregate(b, tf);
  cache.set(key, out);
  return out;
}

async function window(symbol: string, tf: Timeframe, count: number, to?: number) {
  const rs = await remote(symbol);
  if (rs) return remoteWindow(rs, tf, count, to);
  const all = await series(symbol, tf);
  const end = endIndex(all, to);
  const start = Math.max(0, end - count);
  return { candles: all.slice(start, end), hasMore: start > 0 };
}

function runInWorker(msg: WorkerIn): Promise<WorkerOut> {
  return new Promise((resolve) => {
    const w = new Worker(new URL("./backtest.worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<WorkerOut>) => { resolve(e.data); w.terminate(); };
    w.onerror = (e) => { resolve({ ok: false, error: e.message || "The backtest crashed." }); w.terminate(); };
    w.postMessage(msg, [msg.data.buffer]);
  });
}

export const browserApi: Api = {
  mode: "browser",

  async symbols() {
    const stored = await allSymbols();
    const list: SymbolEntry[] = stored.map((s) => {
      const n = s.data.length / 6;
      return { symbol: s.symbol, baseTimeframe: s.baseTimeframe, timeframes: tfsFrom(s.baseTimeframe), bars: n, firstTime: s.data[0] ?? 0, lastTime: s.data[(n - 1) * 6] ?? 0 };
    });
    for (const m of await manifest()) {
      if (!list.some((x) => x.symbol === m.symbol)) list.push({ symbol: m.symbol, baseTimeframe: m.baseTimeframe, timeframes: tfsFrom(m.baseTimeframe), bars: 0, firstTime: m.firstTime, lastTime: m.lastTime });
    }
    return list.sort((a, b) => a.symbol.localeCompare(b.symbol));
  },

  async candles(symbol, tf, limit, to) {
    const w = await window(symbol, tf, limit, to);
    return { symbol, timeframe: tf, candles: w.candles, hasMore: w.hasMore };
  },

  async indicators({ symbol, timeframe, limit, to, specs }) {
    const w = await window(symbol, timeframe, limit + warmupBars(specs, timeframe), to);
    const skip = Math.max(0, w.candles.length - limit);
    return specs.map((s) => {
      const r = computeIndicator(w.candles, s);
      return { ...r, lines: r.lines.map((l) => ({ ...l, values: l.values.slice(skip) })) };
    });
  },

  async bots() {
    return bots.map((b) => ({ id: b.id, name: b.name, description: b.description, inputs: { ...b.inputs }, ...(b.rules ? { rules: b.rules } : {}) }));
  },

  async runBacktest(req) {
    const bot = bots.find((b) => b.id === req.botId) ?? (req.code ? compileBot(req.code, req.botId) : undefined);
    if (!bot) throw new Error(`Unknown bot: ${req.botId}`);
    const rs = await remote(req.symbol);
    const data = rs ? await remoteRange(rs, req.timeframe, req.from, req.to)
      : (await series(req.symbol, req.timeframe)).filter((c) => (req.from === undefined || c.time >= req.from) && (req.to === undefined || c.time <= req.to));
    if (data.length < 2) throw new Error("Not enough bars in that date range.");
    const inputs = { ...bot.inputs, ...req.inputs };
    const out = await runInWorker({ data: pack(data), botId: bot.id, ...(req.code ? { code: req.code } : {}), inputs, costs: req.costs, barSeconds: TIMEFRAME_SECONDS[req.timeframe] });
    if (!out.ok) throw new Error(out.error);
    const result: BacktestResult = {
      id: crypto.randomUUID(), createdAt: Date.now(), request: { ...req, inputs }, botName: bot.name, bars: data.length,
      trades: out.trades, equityR: out.equityR, setups: out.setups, metrics: out.metrics,
    };
    await putRun(result);
    return result;
  },

  async runs() {
    return (await allRuns()).sort((a, b) => b.createdAt - a.createdAt).map((r) => ({
      id: r.id, createdAt: r.createdAt, botName: r.botName, symbol: r.request.symbol, timeframe: r.request.timeframe, trades: r.metrics.trades, netR: r.metrics.netR,
    }));
  },

  async run(id) {
    const r = await getRun(id);
    if (!r) throw new Error("Run not found.");
    return r;
  },

  async news(symbol, from, to) {
    newsP ??= fetch("/data/news.json").then((r) => (r.ok ? (r.json() as Promise<NewsEvent[]>) : [])).catch(() => []);
    return newsFor(await newsP, symbol, from, to);
  },

  async importCsv(symbolRaw, tf, file) {
    const symbol = symbolRaw.toUpperCase();
    const parsed = parseCandleCsv(await file.text());
    if (parsed.length === 0) throw new Error("No candles found in the file.");
    const existing = await getSymbol(symbol);
    const merged = existing && existing.baseTimeframe === tf ? mergeCandles(unpack(existing.data), parsed) : parsed;
    await putSymbol({ symbol, baseTimeframe: tf, data: pack(merged) });
    for (const k of [...cache.keys()]) if (k.startsWith(`${symbol}|`)) cache.delete(k);
    return { symbol, bars: merged.length, firstTime: merged[0]!.time, lastTime: merged[merged.length - 1]!.time };
  },
};
