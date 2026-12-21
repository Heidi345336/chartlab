import { LEVEL_CODES, TIMEFRAME_SECONDS, type Candle, type IndicatorResult, type IndicatorSpec, type Timeframe } from "@chartlab/contract";
import { bucketStart } from "./aggregate.js";

type Series = (number | null)[];

export function sma(values: readonly number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: readonly number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = 0;
  for (let i = 0; i < period; i++) prev += values[i]!;
  prev /= period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder ATR. */
export function atr(candles: readonly Candle[], period: number): Series {
  const out: Series = new Array(candles.length).fill(null);
  let prev = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    const pc = i > 0 ? candles[i - 1]!.close : c.close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    if (i < period) {
      prev += tr;
      if (i === period - 1) { prev /= period; out[i] = prev; }
    } else {
      prev = (prev * (period - 1) + tr) / period;
      out[i] = prev;
    }
  }
  return out;
}

/** Wilder RSI. */
export function rsi(values: readonly number[], period: number): Series {
  const out: Series = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i]! - values[i - 1]!;
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  const val = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  out[period] = val();
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i]! - values[i - 1]!;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = val();
  }
  return out;
}

export function bollinger(values: readonly number[], period: number, mult: number): { mid: Series; upper: Series; lower: Series } {
  const mid = sma(values, period);
  const upper: Series = new Array(values.length).fill(null);
  const lower: Series = new Array(values.length).fill(null);
  for (let i = period - 1; i < values.length; i++) {
    const m = mid[i]!;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (values[j]! - m) ** 2;
    const sd = Math.sqrt(v / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { mid, upper, lower };
}

export function computeIndicator(candles: readonly Candle[], spec: IndicatorSpec): IndicatorResult {
  const closes = candles.map((c) => c.close);
  const p = Math.max(1, Math.floor(spec.period));
  switch (spec.kind) {
    case "EMA": return { id: spec.id, kind: spec.kind, pane: "overlay", lines: [{ name: `EMA ${p}`, values: ema(closes, p) }] };
    case "SMA": return { id: spec.id, kind: spec.kind, pane: "overlay", lines: [{ name: `SMA ${p}`, values: sma(closes, p) }] };
    case "ATR": return { id: spec.id, kind: spec.kind, pane: "separate", lines: [{ name: `ATR ${p}`, values: atr(candles, p) }] };
    case "RSI": return { id: spec.id, kind: spec.kind, pane: "separate", lines: [{ name: `RSI ${p}`, values: rsi(closes, p) }] };
    case "LEVELS": return { id: spec.id, kind: spec.kind, pane: "overlay", lines: candleLevels(candles, spec.levelsTf ?? "D1", spec.levels ?? ["pH", "pL"]) };
    case "BB": {
      const b = bollinger(closes, p, spec.mult ?? 2);
      return { id: spec.id, kind: spec.kind, pane: "overlay", lines: [
        { name: "BB upper", values: b.upper }, { name: "BB mid", values: b.mid }, { name: "BB lower", values: b.lower },
      ] };
    }
  }
}

const LEVEL_STYLE: Record<string, { name: string; color: string }> = {
  O: { name: "Open", color: "#b0b6c3" }, H: { name: "High", color: "#26a69a" }, L: { name: "Low", color: "#ef5350" }, C: { name: "Close", color: "#f0b90b" },
};

/**
 * Previous and current candle levels of a higher timeframe (e.g. yesterday's high, today's open).
 * "Current" values only use bars up to each point, so nothing leaks from the future.
 * The first, partly loaded candle is skipped so its levels are never wrong.
 */
export function candleLevels(candles: readonly Candle[], tf: Timeframe, show: readonly string[]) {
  const want = LEVEL_CODES.filter((c) => show.includes(c));
  const out: Record<string, (number | null)[]> = {};
  for (const c of want) out[c] = new Array<number | null>(candles.length).fill(null);
  let bucket = -1, seen = 0;
  type OHLC = { o: number; h: number; l: number; c: number };
  let cur = null as OHLC | null;
  let prev = null as OHLC | null;
  candles.forEach((k, i) => {
    const b = bucketStart(k.time, tf);
    if (b !== bucket) {
      if (cur && seen > 1) prev = cur;
      bucket = b; seen++;
      cur = { o: k.open, h: k.high, l: k.low, c: k.close };
    } else if (cur) {
      cur.h = Math.max(cur.h, k.high); cur.l = Math.min(cur.l, k.low); cur.c = k.close;
    }
    if (seen < 2) return;
    for (const code of want) {
      const src = code[0] === "p" ? prev : cur;
      if (!src) continue;
      const f = code[1] as "O" | "H" | "L" | "C";
      out[code]![i] = f === "O" ? src.o : f === "H" ? src.h : f === "L" ? src.l : src.c;
    }
  });
  return want.map((code) => ({
    name: `${code[0] === "p" ? "Prev" : "Cur"} ${tf} ${LEVEL_STYLE[code[1]!]!.name}`,
    values: out[code]!, color: LEVEL_STYLE[code[1]!]!.color, dashed: code[0] === "p", step: true,
  }));
}

/**
 * Extra bars an indicator needs before the first bar on screen. Candle Levels needs two whole candles of its
 * own timeframe (e.g. two weeks of M1 bars), so the previous week's levels exist from the first bar shown.
 */
export function warmupBars(specs: readonly IndicatorSpec[], tf: Timeframe): number {
  let w = 1000;
  for (const s of specs) {
    if (s.kind !== "LEVELS") continue;
    const big = TIMEFRAME_SECONDS[s.levelsTf ?? "D1"], small = TIMEFRAME_SECONDS[tf];
    if (big > small) w = Math.max(w, Math.ceil((2.2 * big) / small));
  }
  return w;
}
