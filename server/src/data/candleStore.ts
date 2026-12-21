// Data access: candle files on disk. One binary file per symbol (6 float64 per bar) + a small meta JSON.
import fs from "node:fs";
import path from "node:path";
import type { Candle, SymbolInfo, Timeframe } from "@chartlab/contract";
import { DATA_DIR } from "../config.js";

const DIR = path.join(DATA_DIR, "candles");
const FIELDS = 6;

interface Meta { symbol: string; baseTimeframe: Timeframe; firstTime: number; lastTime: number; bars: number }

const safe = (symbol: string) => symbol.replace(/[^A-Za-z0-9._-]/g, "_");
const binPath = (s: string) => path.join(DIR, `${safe(s)}.bin`);
const metaPath = (s: string) => path.join(DIR, `${safe(s)}.json`);

export function listSymbols(): (SymbolInfo & { baseTimeframe: Timeframe })[] {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => {
    const m = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as Meta;
    return { symbol: m.symbol, firstTime: m.firstTime, lastTime: m.lastTime, bars: m.bars, baseTimeframe: m.baseTimeframe };
  });
}

export function getBaseTimeframe(symbol: string): Timeframe | null {
  if (!fs.existsSync(metaPath(symbol))) return null;
  return (JSON.parse(fs.readFileSync(metaPath(symbol), "utf8")) as Meta).baseTimeframe;
}

export function readCandles(symbol: string): Candle[] {
  const p = binPath(symbol);
  if (!fs.existsSync(p)) return [];
  const buf = fs.readFileSync(p);
  const arr = new Float64Array(buf.buffer, buf.byteOffset, buf.byteLength / 8);
  const out: Candle[] = new Array(arr.length / FIELDS);
  for (let i = 0, j = 0; j < arr.length; i++, j += FIELDS) {
    out[i] = { time: arr[j]!, open: arr[j + 1]!, high: arr[j + 2]!, low: arr[j + 3]!, close: arr[j + 4]!, spread: arr[j + 5]! };
  }
  return out;
}

/** Replaces the stored candles for a symbol. Candles must be sorted and de-duplicated. */
export function writeCandles(symbol: string, baseTimeframe: Timeframe, candles: readonly Candle[]): void {
  fs.mkdirSync(DIR, { recursive: true });
  const arr = new Float64Array(candles.length * FIELDS);
  candles.forEach((c, i) => {
    const j = i * FIELDS;
    arr[j] = c.time; arr[j + 1] = c.open; arr[j + 2] = c.high; arr[j + 3] = c.low; arr[j + 4] = c.close; arr[j + 5] = c.spread;
  });
  fs.writeFileSync(binPath(symbol), Buffer.from(arr.buffer));
  const meta: Meta = {
    symbol, baseTimeframe, bars: candles.length,
    firstTime: candles[0]?.time ?? 0, lastTime: candles[candles.length - 1]?.time ?? 0,
  };
  fs.writeFileSync(metaPath(symbol), JSON.stringify(meta, null, 2));
}
