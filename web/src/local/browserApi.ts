// In-browser implementation of the API, used by the hosted site. Same behaviour as the local server.
import { TIMEFRAMES, TIMEFRAME_SECONDS, type BacktestResult, type Candle, type Timeframe } from "@chartlab/contract";
import { aggregate, computeIndicator, endIndex, mergeCandles, parseCandleCsv } from "@chartlab/engine";
import { bots } from "@chartlab/bots";
import type { Api, SymbolEntry } from "../apiTypes.js";
import { allRuns, allSymbols, getRun, getSymbol, putRun, putSymbol } from "./db.js";
import { pack, unpack } from "./pack.js";
import type { WorkerIn, WorkerOut } from "./backtest.worker.js";

/** Free sample data shipped with the site (public/sample). */
const SAMPLES: { symbol: string; baseTimeframe: Timeframe; url: string }[] = [
  { symbol: "XAUUSD", baseTimeframe: "M15", url: "/sample/XAUUSD_M15.bin" },
];

const tfsFrom = (base: Timeframe) => TIMEFRAMES.filter((t) => TIMEFRAME_SECONDS[t] >= TIMEFRAME_SECONDS[base]);
const cache = new Map<string, Candle[]>();

async function base(symbol: string): Promise<{ tf: Timeframe; candles: Candle[] }> {
  const stored = await getSymbol(symbol);
  if (stored) {
    const key = `${symbol}|${stored.baseTimeframe}`;
    let c = cache.get(key);
    if (!c) { c = unpack(stored.data); cache.set(key, c); }
    return { tf: stored.baseTimeframe, candles: c };
  }
  const s = SAMPLES.find((x) => x.symbol === symbol);
  if (!s) throw new Error(`No data for ${symbol}. Import it first.`);
  const key = `${symbol}|${s.baseTimeframe}`;
  let c = cache.get(key);
  if (!c) {
    const res = await fetch(s.url);
    if (!res.ok) throw new Error("Couldn't download the sample data.");
    c = unpack(new Float64Array(await res.arrayBuffer()));
    cache.set(key, c);
  }
  return { tf: s.baseTimeframe, candles: c };
}

async function series(symbol: string, tf: Timeframe): Promise<Candle[]> {
  const key = `${symbol}|${tf}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const b = await base(symbol);
  if (TIMEFRAME_SECONDS[tf] < TIMEFRAME_SECONDS[b.tf]) throw new Error(`${symbol} only has ${b.tf} data, so ${tf} isn't available.`);
  const out = tf === b.tf ? b.candles : aggregate(b.candles, tf);
  cache.set(key, out);
  return out;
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
    for (const s of SAMPLES) {
      if (!list.some((x) => x.symbol === s.symbol)) list.push({ symbol: s.symbol, baseTimeframe: s.baseTimeframe, timeframes: tfsFrom(s.baseTimeframe), bars: 0, firstTime: 0, lastTime: 0, sample: true });
    }
    return list.sort((a, b) => a.symbol.localeCompare(b.symbol));
  },

  async candles(symbol, tf, limit, to) {
    const all = await series(symbol, tf);
    const end = endIndex(all, to);
    const start = Math.max(0, end - limit);
    return { symbol, timeframe: tf, candles: all.slice(start, end), hasMore: start > 0 };
  },

  async indicators({ symbol, timeframe, limit, to, specs }) {
    const all = await series(symbol, timeframe);
    const end = endIndex(all, to);
    const start = Math.max(0, end - limit);
    const from = Math.max(0, start - 1000);
    const window = all.slice(from, end);
    return specs.map((s) => {
      const r = computeIndicator(window, s);
      return { ...r, lines: r.lines.map((l) => ({ name: l.name, values: l.values.slice(start - from) })) };
    });
  },

  async bots() {
    return bots.map((b) => ({ id: b.id, name: b.name, description: b.description, inputs: { ...b.inputs } }));
  },

  async runBacktest(req) {
    const bot = bots.find((b) => b.id === req.botId);
    if (!bot) throw new Error(`Unknown bot: ${req.botId}`);
    const all = await series(req.symbol, req.timeframe);
    const data = all.filter((c) => (req.from === undefined || c.time >= req.from) && (req.to === undefined || c.time <= req.to));
    if (data.length < 2) throw new Error("Not enough bars in that date range.");
    const inputs = { ...bot.inputs, ...req.inputs };
    const out = await runInWorker({ data: pack(data), botId: bot.id, inputs, costs: req.costs, barSeconds: TIMEFRAME_SECONDS[req.timeframe] });
    if (!out.ok) throw new Error(out.error);
    const result: BacktestResult = {
      id: crypto.randomUUID(), createdAt: Date.now(), request: { ...req, inputs }, botName: bot.name, bars: data.length,
      trades: out.trades, equityR: out.equityR, metrics: out.metrics,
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
